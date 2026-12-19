// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen
#include "widget_layer.h"
#include "widgets.h"
#include "settings.h"
#include "widget_list.h"
#include "widget_fonts.h"
#include "widget_layout_calc.h"
#include "widget_text.h"
#include "shadow_skip_calc.h"
#include "clock_face_calc.h"
#include "test_hooks.h"
#include "alarms.h"
#include "alarm_calc.h"
#include "alarm_place.h"
#include "headers.h"
#include "theme.h"
#include "group_layout_calc.h"

// One widget as shown: a member of a slot, measured, with its own header and alarm highlight.
typedef struct {
  WidgetCtx ctx;
  WidgetSize size;
  WlItemDims dims;
  const HeaderRec *head;   // the header above the value (headers.h), NULL = none; its size is in dims
  bool highlight;          // its alarm is active with the highlight signal
} Member;

typedef enum { A_SINGLE, A_VSTACK, A_HSTACK } ActiveKind;

// One slot as shown right now. A plain slot, a rotate and a first group show ONE member (m, the member `shown`);
// a vstack / hstack shows all members (list[0..n-1], from s_pool). The slot reserves slot_h: the tallest member
// (header included), the sum of a vstack's rows, so the column does not reflow as a group rotates.
typedef struct {
  ActiveKind kind;
  int16_t slot_h;
  uint8_t shown;     // A_SINGLE: the member shown (its alarm decides the placement)
  bool hidden;       // Blank placement and the alarm is off: the slot stays, nothing is drawn
  Member m;          // A_SINGLE
  Member *list;      // stacks: the members
  uint8_t n;
  GlHStack hl;       // A_HSTACK: the row layout
  const char *delim; // A_HSTACK: the delimiter text
  int16_t delim_w;
  bool front_icon;   // A_HSTACK: member 0's icon is a graphical one (in front of the row), not its unit
} Active;

// An item with its final boxes.
typedef struct {
  WidgetCtx ctx;
  GRect icon_box, value_box;
  bool has_icon, has_value;
  bool highlight;    // alarm colours on a rounded rectangle
  bool hidden;       // reserves its slot, draws nothing
  const HeaderRec *head;   // drawn at head_box (below the hands, in the foreground colour)
  GRect head_box;
  const char *delim;       // an hstack delimiter: this text drawn at value_box in ctx.font (no widget)
} Placed;

_Static_assert(MAX_WIDGET_SLOTS <= AP_MAX_SLOTS, "alarm_place.h holds one column");
// An hstack of 6 members is up to 12 items (values, units, delimiters, the shared unit).
#define MAX_PLACED SS_MAX_ITEMS
// Members of the vstack / hstack slots of one frame (a stack beyond it shows like a rotate group).
#define MEMBER_POOL (2 * MAX_GROUP_MEMBERS * 2)
static Member s_pool[MEMBER_POOL];
static int s_pool_used;

static WidgetSlot s_slots[WIDGET_POS_COUNT][MAX_WIDGET_SLOTS];
static int s_slot_count[WIDGET_POS_COUNT];
static Placed s_placed[MAX_PLACED];
static int s_placed_count;
static GRect s_bounds;    // the face's bounds of this frame
static SsScene s_scene;   // this frame's hands and widget boxes, for skipping invisible shadows

// The WidgetAlarms list number of a widget position (alarm_list.h: 0 centre, 1 left, 2 right).
static int alarm_list_of(int pos) {
  return pos == WIDGET_POS_CENTER ? ALARM_LIST_CENTRE : (pos == WIDGET_POS_LEFT ? ALARM_LIST_LEFT : ALARM_LIST_RIGHT);
}

void WidgetLayer_init(void) {
  Widgets_init();
  WidgetLayer_reload();
}

void WidgetLayer_deinit(void) { Widgets_deinit(); }

void WidgetLayer_reload(void) {
  for (int pos = 0; pos < WIDGET_POS_COUNT; pos++) {
    int n;
    const uint8_t *list = Settings_widgetList(pos, &n);
    s_slot_count[pos] = WidgetList_parse(list, n, s_slots[pos], MAX_WIDGET_SLOTS);
  }
  // The alarm records follow the lists (every list change ends here).
  const WidgetSlot *lists[ALARM_LIST_COUNT];
  int counts[ALARM_LIST_COUNT];
  for (int pos = 0; pos < WIDGET_POS_COUNT; pos++) {
    lists[alarm_list_of(pos)] = s_slots[pos];
    counts[alarm_list_of(pos)] = s_slot_count[pos];
  }
  Alarms_sanitize(lists, counts);
  Headers_sanitize(lists, counts);   // same list numbering
}

// head = the widget's header (NULL = none): its height and width in its own font go into the dims.
static WlItemDims dims_of(const WidgetCtx *c, const WidgetSize *s, const HeaderRec *head) {
  WlItemDims d = { c->font, s->value_w, s->ink_h, s->icon_w, s->icon_h, s->unit_inline,
                   s->value_desc, s->unit_desc, 0, 0 };
  if (head) {
    d.head_h = wl_header_height(head->font, head->text);
    d.head_w = d.head_h > 0 ? WidgetText_width(head->text, head->font) : 0;
  }
  return d;
}

// The font of a member: the test-hook override, else the one in its flags, else the
// position's default (side widgets Gothic medium, centre Bitham large).
static int font_for(int pos, uint8_t flags) {
  int forced = TestHooks_font(pos);
  if (forced >= 0) { return forced; }
  int f = WidgetList_flagFont(flags);
  if (f != WL_FONT_POS_DEFAULT) { return f; }
  return pos == WIDGET_POS_CENTER ? WIDGET_FONT_DEFAULT_CENTER : WIDGET_FONT_DEFAULT_SIDE;
}

// font_override >= 0 measures the member in that font (a replacer in the slot of the widget above).
static void measure_member(int pos, const WidgetSlot *slot, int member, int font_override, WidgetCtx *ctx, WidgetSize *size) {
  ctx->id = slot->members[member];
  ctx->font = (uint8_t)(font_override >= 0 ? font_override : font_for(pos, slot->flags[member]));
  ctx->ident = (uint8_t)WidgetList_flagIdent(slot->flags[member]);
  Widgets_get(ctx->id)->measure(ctx, size);
}

static const HeaderRec *head_of(int pos, int idx, int member) {
  return Headers_get((uint8_t)alarm_list_of(pos), (uint8_t)idx, (uint8_t)member);
}

static void make_member(int pos, const WidgetSlot *slot, int idx, int m, bool with_head, Member *out) {
  measure_member(pos, slot, m, -1, &out->ctx, &out->size);
  out->head = with_head ? head_of(pos, idx, m) : NULL;
  out->dims = dims_of(&out->ctx, &out->size, out->head);
  out->highlight = false;
}

// The member whose placement alarm and font stand for the slot.
static const Member *lead_member(const Active *a) { return a->kind == A_SINGLE ? &a->m : &a->list[0]; }

// An hstack: member 0's icon in front (a graphical one; the other members' icons are not drawn), the values with the
// delimiter between them, each unit after its value, or the shared unit once at the end (gl_hstack_unit_once). The
// header is member 0's. Every member gets member 0's header room so the values share a baseline.
static void resolve_hstack(int pos, int idx, const WidgetSlot *slot, Active *a) {
  GlHMember gm[MAX_GROUP_MEMBERS];
  char unit[MAX_GROUP_MEMBERS][24];
  WlItemDims dims[MAX_GROUP_MEMBERS];
  int n = slot->count;
  for (int m = 0; m < n; m++) {
    Member *mm = &a->list[m];
    make_member(pos, slot, idx, m, m == 0, mm);
    bool is_unit = mm->size.icon_w > 0 && Widgets_unitText(&mm->ctx, unit[m], sizeof(unit[m]));
    gm[m].value_w = mm->size.value_w;
    gm[m].unit = is_unit ? unit[m] : NULL;
    gm[m].unit_w = is_unit ? mm->size.icon_w : 0;
    gm[m].icon_w = (m == 0 && !is_unit) ? mm->size.icon_w : 0;
    if (m > 0 && !is_unit) {   // only member 0 has an icon in the row
      mm->size.icon_w = 0; mm->size.icon_h = 0; mm->size.unit_inline = false; mm->size.unit_desc = false;
      mm->dims = dims_of(&mm->ctx, &mm->size, NULL);
    }
    if (m > 0) { mm->dims.head_h = a->list[0].dims.head_h; mm->dims.head_w = 0; }
  }
  for (int m = 0; m < n; m++) { dims[m] = a->list[m].dims; }
  a->delim = gl_delim_text(slot->delim, a->list[0].ctx.font);
  a->delim_w = (int16_t)WidgetText_width(a->delim, a->list[0].ctx.font);
  a->front_icon = gm[0].icon_w > 0;
  gl_hstack_layout(gm, n, a->delim_w, &a->hl);
  a->slot_h = (int16_t)gl_group_height(WL_GROUP_HSTACK, dims, n);
  a->kind = A_HSTACK;
  a->n = (uint8_t)n;
}

// idx = the slot's index in its list (the header and alarm records are keyed by it and the member).
static void resolve_slot(int pos, int idx, const WidgetSlot *slot, int sod, Active *a) {
  int type = slot->count > 1 ? slot->type : WL_GROUP_ROTATE;
  a->kind = A_SINGLE;
  a->slot_h = 0;
  a->hidden = false;
  a->shown = 0;
  a->list = NULL;
  a->n = 0;
  if ((type == WL_GROUP_VSTACK || type == WL_GROUP_HSTACK) && s_pool_used + slot->count <= MEMBER_POOL) {
    a->list = &s_pool[s_pool_used];
    s_pool_used += slot->count;
    if (type == WL_GROUP_HSTACK) {
      resolve_hstack(pos, idx, slot, a);
    } else {
      WlItemDims dims[MAX_GROUP_MEMBERS];
      for (int m = 0; m < slot->count; m++) {
        make_member(pos, slot, idx, m, true, &a->list[m]);
        dims[m] = a->list[m].dims;
      }
      a->slot_h = (int16_t)gl_group_height(WL_GROUP_VSTACK, dims, slot->count);
      a->kind = A_VSTACK;
      a->n = slot->count;
    }
    return;
  }
  int sec = WidgetList_intervalSeconds(slot->interval_code);
  int shown = WidgetSlot_activeIndex(slot, sod);
  if (type == WL_GROUP_FIRST) {
    bool act[MAX_GROUP_MEMBERS];
    for (int m = 0; m < slot->count; m++) {
      uint8_t sig;
      act[m] = false;
      if (!Alarms_info((uint8_t)alarm_list_of(pos), (uint8_t)idx, (uint8_t)m, &sig, &act[m])) { act[m] = false; }
    }
    shown = gl_first_pick(act, slot->count, sec > 0 ? sod / sec : 0);
  }
  a->shown = (uint8_t)shown;
  for (int m = 0; m < slot->count; m++) {
    Member mm;
    make_member(pos, slot, idx, m, true, &mm);
    if (m == shown) { a->m = mm; }
    int h = wl_item_height(&mm.dims);
    if (h > a->slot_h) { a->slot_h = (int16_t)h; }
  }
}

// Seconds-of-day drives the rotating-slot member selection. A build-time override
// pins it for deterministic rotation screenshots.
static int seconds_of_day(void) {
#ifdef ROTATION_FAKE_SECONDS
  return ROTATION_FAKE_SECONDS;
#else
  time_t t = time(NULL);
  struct tm *lt = localtime(&t);
  return lt->tm_hour * 3600 + lt->tm_min * 60 + lt->tm_sec;
#endif
}

static void column_heights(const Active *col, int n, int16_t *h) {
  for (int i = 0; i < n; i++) { h[i] = col[i].slot_h; }
}

// The minute of the day the placement rotation runs on (TestTime in a TEST_HOOKS build).
static int minute_of_day(void) {
  time_t t = time(NULL);
  struct tm lt = *localtime(&t);
  TestHooks_applyTime(&lt);
  return lt.tm_hour * 60 + lt.tm_min;
}

// The alarm state and placement of one column (alarm_place.h): the slots are compacted in place, so
// Hidden-while-off and Replace-while-off slots (and a shown replacer's own slot) take no space, a
// Blank slot keeps its measured size (hidden = draws nothing), and the slot of a replaced widget now
// holds its replacer, measured in the TARGET's font with the replacer's own ident and its OWN header (re-measured:
// the target's header is not shown over it; a replacer without one has none). Such a slot is as high
// as the taller of the target and the replacer (so a rotation never shrinks it below the target's height).
// Returns the new slot count.
static int apply_alarms(int pos, const WidgetSlot *slots, Active *col, int n, int minute) {
  ApIn in[MAX_WIDGET_SLOTS];
  uint8_t sig[MAX_WIDGET_SLOTS];
  uint8_t lead[MAX_WIDGET_SLOTS];   // the member whose alarm places the slot: the shown one, member 0 of a stack
  ApOut out[MAX_WIDGET_SLOTS];
  uint8_t list = (uint8_t)alarm_list_of(pos);
  for (int i = 0; i < n; i++) {
    bool act = false;
    sig[i] = 0;
    lead[i] = col[i].kind == A_SINGLE ? col[i].shown : 0;
    if (!Alarms_info(list, (uint8_t)i, lead[i], &sig[i], &act)) { sig[i] = 0; act = false; }
    in[i].place = AlarmCalc_place(sig[i]);
    in[i].active = act;
  }
  AlarmPlace_resolve(in, n, minute, out);
  int m = 0;   // m <= i always: writing col[m] never clobbers a slot still to be read
  for (int i = 0; i < n; i++) {
    if (out[i].kind == AP_NONE) { continue; }
    Active a = col[i];
    if (out[i].kind == AP_BLANK) {
      a.hidden = true;
    } else if (out[i].kind == AP_OWN) {
      if (a.kind == A_SINGLE) {
        a.m.highlight = in[i].active && (sig[i] & ALARM_SIG_HIGHLIGHT);
      } else {   // each member of a stack highlights on its own alarm
        for (int k = 0; k < a.n; k++) {
          uint8_t ms = 0;
          bool mact = false;
          a.list[k].highlight = Alarms_info(list, (uint8_t)i, (uint8_t)k, &ms, &mact) && mact && (ms & ALARM_SIG_HIGHLIGHT);
        }
      }
    } else {   // AP_REPLACER (shown as one member; a stack replacer shows its member 0)
      int r = out[i].from;
      int font = lead_member(&a)->ctx.font;
      a.kind = A_SINGLE;
      a.shown = lead[r];
      measure_member(pos, &slots[r], lead[r], font, &a.m.ctx, &a.m.size);
      a.m.head = head_of(pos, r, lead[r]);
      a.m.dims = dims_of(&a.m.ctx, &a.m.size, a.m.head);
      int h = wl_item_height(&a.m.dims);
      if (h > a.slot_h) { a.slot_h = (int16_t)h; }
      a.m.highlight = (sig[r] & ALARM_SIG_HIGHLIGHT) != 0;   // a replacer is only shown while active
    }
    col[m++] = a;
  }
  return m;
}

// Add an item with its final boxes; the slot rect (everything the widget draws, see wl_place_v) is what other
// shadows must not touch.
static void push(const Placed *src, int slot_top, int slot_h) {
  if (s_placed_count >= MAX_PLACED) { return; }
  Placed *p = &s_placed[s_placed_count++];
  *p = *src;
  SsItem *it = &s_scene.item[s_placed_count - 1];
  int x0 = 1000, x1 = -1000;
  if (p->has_value) { x0 = p->value_box.origin.x; x1 = x0 + p->value_box.size.w; }
  if (p->has_icon) {
    if (p->icon_box.origin.x < x0) { x0 = p->icon_box.origin.x; }
    if (p->icon_box.origin.x + p->icon_box.size.w > x1) { x1 = p->icon_box.origin.x + p->icon_box.size.w; }
  }
  if (p->head) {   // the header is ink too
    if (p->head_box.origin.x < x0) { x0 = p->head_box.origin.x; }
    if (p->head_box.origin.x + p->head_box.size.w > x1) { x1 = p->head_box.origin.x + p->head_box.size.w; }
  }
  it->used = !p->hidden && (p->has_value || p->has_icon);   // a hidden item has no ink for a neighbour's shadow to avoid
  it->has_icon = p->has_icon;
  it->icon = ss_rect(p->icon_box.origin.x, p->icon_box.origin.y, p->icon_box.size.w, p->icon_box.size.h);
  it->slot = ss_rect(x0, slot_top, x1 - x0, slot_h);
  s_scene.n_items = s_placed_count;
}

// Place a member whose slot is slot_h high from slot_top (wl_place_v keeps everything it draws, descenders
// included, inside the slot; a widget without a value is centred as it is).
static void place_member(const Member *mem, bool hidden, int pos, int screen_w, int slot_top, int slot_h) {
  WlHPlace hp;
  wl_place_h((WlPosition)pos, screen_w, CF_STRIP_W, mem->size.value_w, mem->size.icon_w, &hp);
  WlVPlace vp;
  wl_place_v(&mem->dims, slot_h, &vp);
  Placed p;
  memset(&p, 0, sizeof(p));
  p.ctx = mem->ctx;
  p.highlight = mem->highlight && !hidden;
  p.hidden = hidden;
  p.has_value = mem->size.value_w > 0;
  p.has_icon = mem->size.icon_w > 0;
  p.value_box = GRect(hp.value_x, slot_top + vp.ink_top, mem->size.value_w, mem->size.ink_h);
  p.icon_box = GRect(hp.icon_x, slot_top + vp.icon_top, mem->size.icon_w, mem->size.icon_h);
  p.head = mem->dims.head_h > 0 ? mem->head : NULL;
  if (p.head) {
    p.head_box = GRect(wl_header_x((WlPosition)pos, screen_w, CF_STRIP_W, mem->dims.head_w, mem->size.value_w, mem->size.icon_w, &hp),
                       slot_top + vp.head_top, mem->dims.head_w, mem->dims.head_h);
  }
  push(&p, slot_top, slot_h);
}

static void place_hstack(const Active *a, int pos, int screen_w, int slot_top, int slot_h) {
  const GlHStack *hl = &a->hl;
  WlHPlace hp;
  wl_place_h((WlPosition)pos, screen_w, CF_STRIP_W, hl->total_w, 0, &hp);
  int x0 = hp.value_x;
  for (int i = 0; i < a->n; i++) {
    const Member *mem = &a->list[i];
    WlVPlace vp;
    wl_place_v(&mem->dims, slot_h, &vp);
    Placed p;
    memset(&p, 0, sizeof(p));
    p.ctx = mem->ctx;
    p.highlight = mem->highlight && !a->hidden;
    p.hidden = a->hidden;
    p.has_value = mem->size.value_w > 0;
    p.value_box = GRect(x0 + hl->value_x[i], slot_top + vp.ink_top, mem->size.value_w, mem->size.ink_h);
    int ix = -1;   // member 0's front icon, or the member's own unit after its value (not when the unit is shared)
    if (i == 0 && a->front_icon) { ix = hl->icon_x; }
    else if (!hl->unit_once && mem->size.icon_w > 0) { ix = hl->unit_x[i]; }
    if (ix >= 0 && mem->size.icon_w > 0) {
      p.has_icon = true;
      p.icon_box = GRect(x0 + ix, slot_top + vp.icon_top, mem->size.icon_w, mem->size.icon_h);
    }
    if (i == 0 && mem->dims.head_h > 0 && mem->head) {
      p.head = mem->head;
      p.head_box = GRect(wl_header_x((WlPosition)pos, screen_w, CF_STRIP_W, mem->dims.head_w, hl->total_w, 0, &hp),
                         slot_top + vp.head_top, mem->dims.head_w, mem->dims.head_h);
    }
    push(&p, slot_top, slot_h);
    if (i < a->n - 1) {   // the delimiter after it, on the same baseline
      Placed d;
      memset(&d, 0, sizeof(d));
      d.ctx = a->list[0].ctx;
      d.hidden = a->hidden;
      d.has_value = a->delim_w > 0;
      d.delim = a->delim;
      d.value_box = GRect(x0 + hl->delim_x[i], slot_top + vp.ink_top, a->delim_w, mem->size.ink_h);
      push(&d, slot_top, slot_h);
    }
  }
  if (hl->unit_once && a->list[0].size.icon_w > 0) {   // the shared unit, drawn by member 0
    const Member *mem = &a->list[0];
    WlVPlace vp;
    wl_place_v(&mem->dims, slot_h, &vp);
    Placed u;
    memset(&u, 0, sizeof(u));
    u.ctx = mem->ctx;
    u.hidden = a->hidden;
    u.has_icon = true;
    u.icon_box = GRect(x0 + hl->once_x, slot_top + vp.icon_top, mem->size.icon_w, mem->size.icon_h);
    push(&u, slot_top, slot_h);
  }
}

static void place(const Active *a, int pos, int screen_w, int slot_top, int slot_h) {
  if (a->kind == A_VSTACK) {
    WlItemDims dims[MAX_GROUP_MEMBERS];
    GlVStack vs;
    for (int i = 0; i < a->n; i++) { dims[i] = a->list[i].dims; }
    gl_vstack_layout(dims, a->n, &vs);
    for (int i = 0; i < a->n; i++) {
      place_member(&a->list[i], a->hidden, pos, screen_w, slot_top + vs.top[i], vs.height[i]);
    }
  } else if (a->kind == A_HSTACK) {
    place_hstack(a, pos, screen_w, slot_top, slot_h);
  } else {
    place_member(&a->m, a->hidden, pos, screen_w, slot_top, slot_h);
  }
}

static void place_column(const Active *col, int n, int pos, GRect bounds) {
  int top, bottom;
  wl_column_bounds(bounds.size.h, CF_STRIP_W, &top, &bottom);
  int16_t h[MAX_WIDGET_SLOTS + 1], ys[MAX_WIDGET_SLOTS + 1];
  column_heights(col, n, h);
  wl_column_layout(h, n, top, bottom, ys);
  for (int i = 0; i < n; i++) {
    place(&col[i], pos, bounds.size.w, ys[i], col[i].slot_h);
  }
}

void WidgetLayer_prepare(GRect bounds) {
  s_bounds = bounds;
  s_placed_count = 0;
  s_scene.n_items = 0;
  s_scene.has_hands = false;
  s_pool_used = 0;
  int sod = seconds_of_day();
  Alarms_evaluate();   // the states the layout and the signals below read

  static Active col[WIDGET_POS_COUNT][MAX_WIDGET_SLOTS + 1];
  int n[WIDGET_POS_COUNT];
  for (int c = 0; c < WIDGET_POS_COUNT; c++) {
    n[c] = s_slot_count[c];
    for (int i = 0; i < n[c]; i++) { resolve_slot(c, i, &s_slots[c][i], sod, &col[c][i]); }
  }
  int minute = minute_of_day();
  for (int c = 0; c < WIDGET_POS_COUNT; c++) { n[c] = apply_alarms(c, s_slots[c], col[c], n[c], minute); }
  place_column(col[0], n[0], WIDGET_POS_LEFT, bounds);
  place_column(col[1], n[1], WIDGET_POS_RIGHT, bounds);

  place_column(col[2], n[2], WIDGET_POS_CENTER, bounds);
}

void WidgetLayer_drawIcons(GContext *ctx) {
  // the headers, in the foreground colour and unshadowed (the alarm colours are for the value only)
  graphics_context_set_text_color(ctx, theme.timeColor);
  for (int i = 0; i < s_placed_count; i++) {
    const Placed *p = &s_placed[i];
    if (!p->hidden && p->head) {
      WidgetText_drawAtBaseline(ctx, p->head->text, p->head->font, p->head_box.origin.x,
                                p->head_box.origin.y + wl_header_baseline(p->head->font));
    }
  }
  for (int i = 0; i < s_placed_count; i++) {
    const Placed *p = &s_placed[i];
    // the highlight covers only the value, so an icon / unit beside it stays below the hands as usual
    if (!p->hidden && p->has_icon && !Widgets_iconOnTop(&p->ctx)) { Widgets_get(p->ctx.id)->draw_icon(ctx, &p->ctx, p->icon_box); }
  }
}

#define HIGHLIGHT_PAD 3
#define HIGHLIGHT_RADIUS 3

// The highlight rectangle of a placed item: around its VALUE only (plus the pad), so the icon / unit
// beside it and the room for the hands stay as they are; an icon-only widget (no value drawn) gets
// it around the icon. Kept inside the face without the tick strip.
static GRect highlight_box(const Placed *p) {
  return (p->has_value && !Widgets_iconOnTop(&p->ctx)) ? p->value_box : p->icon_box;
}

static GRect highlight_rect(const Placed *p, GRect bounds) {
  GRect b = highlight_box(p);
  int x0 = b.origin.x - HIGHLIGHT_PAD, y0 = b.origin.y - HIGHLIGHT_PAD;
  int x1 = b.origin.x + b.size.w + HIGHLIGHT_PAD, y1 = b.origin.y + b.size.h + HIGHLIGHT_PAD;
  if (x0 < CF_STRIP_W) { x0 = CF_STRIP_W; }
  if (y0 < CF_STRIP_W) { y0 = CF_STRIP_W; }
  if (x1 > bounds.size.w - CF_STRIP_W) { x1 = bounds.size.w - CF_STRIP_W; }
  if (y1 > bounds.size.h - CF_STRIP_W) { y1 = bounds.size.h - CF_STRIP_W; }
  return GRect(x0, y0, x1 > x0 ? x1 - x0 : 0, y1 > y0 ? y1 - y0 : 0);
}

void WidgetLayer_drawValues(GContext *ctx, const CfHandPose *hour, const CfHandPose *minute, GPoint pivot) {
  s_scene.hand[0] = *hour;
  s_scene.hand[1] = *minute;
  s_scene.cx = pivot.x;
  s_scene.cy = pivot.y;
  s_scene.has_hands = true;
  // the highlight rectangles first, so no neighbour's ink is painted over
  for (int i = 0; i < s_placed_count; i++) {
    if (!s_placed[i].highlight || !s_scene.item[i].used) { continue; }
    graphics_context_set_fill_color(ctx, theme.alarmBgColor);
    graphics_fill_rect(ctx, highlight_rect(&s_placed[i], s_bounds), HIGHLIGHT_RADIUS, GCornersAll);
  }
  for (int i = 0; i < s_placed_count; i++) {
    const Placed *p = &s_placed[i];
    if (p->hidden) { continue; }
    WidgetText_setShadowScene(&s_scene, i);
    // alarm colours only on the highlighted part: the value, or an icon-only widget's icon
    Widgets_setAlarmColors(p->highlight);
    if (p->delim) {
      Widgets_drawText(ctx, p->delim, p->ctx.font, p->value_box);
    } else if (p->has_value) {
      Widgets_get(p->ctx.id)->draw_value(ctx, &p->ctx, p->value_box, GTextAlignmentLeft);
    }
    if (p->has_icon && Widgets_iconOnTop(&p->ctx)) {   // icon-only: above the hands, shadowed
      Widgets_get(p->ctx.id)->draw_icon(ctx, &p->ctx, p->icon_box);
    }
  }
  Widgets_setAlarmColors(false);
  WidgetText_setShadowScene(NULL, 0);
}
