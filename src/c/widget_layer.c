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
#include "gfx.h"
#include "reveal.h"
#include "units.h"
#include "reveal_calc.h"
#include "theme.h"
#include "group_layout_calc.h"

// One widget as shown: a member of a slot, measured, with its own header and alarm highlight.
typedef struct {
  WidgetCtx ctx;
  WidgetSize size;
  WlItemDims dims;
  const HeaderRec *head;   // the header above the value (headers.h), NULL = none; its size is in dims
  bool highlight;          // its alarm is active with the highlight signal
  uint8_t rv;              // REVEAL_UNIT / REVEAL_HEADER: that part shows only on a shake (reveal.h)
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
  const char *group_unit;   // A_HSTACK: the last member's custom unit text (units.h), drawn once at the end instead of the members' units; NULL = none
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
  bool is_unit;            // the icon box holds a unit label (not an icon): the shake reveal decides where it is drawn
  uint8_t rv;              // REVEAL_UNIT / REVEAL_HEADER: that part shows only on a shake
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
  Gfx_sanitize(lists, counts);
  Reveal_sanitize(lists, counts);
  Units_sanitize(lists, counts);
}

// head = the widget's header (NULL = none): its height and width in its own font go into the dims.
static WlItemDims dims_of(const WidgetCtx *c, const WidgetSize *s, const HeaderRec *head) {
  WlItemDims d = { c->font, s->value_w, s->ink_h, s->icon_w, s->icon_h, s->unit_inline,
                   s->value_desc, s->unit_desc, 0, 0, s->unit_top, s->value_asc, s->value_drop, s->value_rise, s->value_text, false, s->unit_lift };
  if (head) {
    d.head_h = wl_header_height(head->font, head->text);
    d.head_w = d.head_h > 0 ? WidgetText_width(head->text, head->font) : 0;
  }
  return d;
}

// The font of a member: the test-hook override, else the one in its flags, else the position's default (side widgets
// Gothic medium, centre Bitham large); a row whose font only sets a size (icon alone, bar, graph; ctx already filled in
// except for its font) takes WL_FONT_SIZE_DEFAULT instead (wl_effective_font); a bar and an icon alone ignore the stored font altogether.
static int font_for(int pos, uint8_t flags, const WidgetCtx *ctx) {
  int forced = TestHooks_font(pos);
  if (forced >= 0) { return forced; }
  int col_def = pos == WIDGET_POS_CENTER ? WIDGET_FONT_DEFAULT_CENTER : WIDGET_FONT_DEFAULT_SIDE;
  if (Widgets_fontFixed(ctx)) { return WL_FONT_SIZE_DEFAULT; }
  return wl_effective_font(WidgetList_flagFont(flags), col_def, Widgets_sizeOnly(ctx));
}

// font_override >= 0 measures the member in that font (a replacer in the slot of the widget above).
static void measure_member(int pos, int idx, const WidgetSlot *slot, int member, int font_override, bool allow_gfx, WidgetCtx *ctx, WidgetSize *size) {
  ctx->id = slot->members[member];
  ctx->ident = (uint8_t)WidgetList_flagIdent(slot->flags[member]);
  const GfxRec *g = Gfx_get((uint8_t)alarm_list_of(pos), (uint8_t)idx, (uint8_t)member);
  ctx->gfx = (allow_gfx || (g && g->kind == GFX_KIND_ICON)) ? g : NULL;   // a Side by side member shows its number, but an icon alone has its Height
  ctx->column = (uint8_t)alarm_list_of(pos);   // the gfx list numbering: 0 centre, 1 left, 2 right
  ctx->unit_text = Units_get((uint8_t)alarm_list_of(pos), (uint8_t)idx, (uint8_t)member);   // a custom unit (native widgets; plugin rows carry theirs in PluginData)
  ctx->unit_group = false;
  ctx->font = (uint8_t)(font_override >= 0 ? font_override : font_for(pos, slot->flags[member], ctx));
  Widgets_get(ctx->id)->measure(ctx, size);
}

static const HeaderRec *head_of(int pos, int idx, int member) {
  return Headers_get((uint8_t)alarm_list_of(pos), (uint8_t)idx, (uint8_t)member);
}

// allow_gfx: false for a member of a Side by side row, which always shows its number.
static void make_member(int pos, const WidgetSlot *slot, int idx, int m, bool with_head, bool allow_gfx, Member *out) {
  measure_member(pos, idx, slot, m, -1, allow_gfx, &out->ctx, &out->size);
  out->head = with_head ? head_of(pos, idx, m) : NULL;
  out->dims = dims_of(&out->ctx, &out->size, out->head);
  out->highlight = false;
  out->rv = Reveal_mask((uint8_t)alarm_list_of(pos), (uint8_t)idx, (uint8_t)m);
}

// An hstack: member 0's icon in front (a graphical one; the other members' icons are not drawn), the values with the
// delimiter between them, each unit after its value, or the shared unit once at the end (gl_hstack_unit_once). The
// header is member 0's. Every member gets member 0's header room so the values share a baseline.
static void resolve_hstack(int pos, int idx, const WidgetSlot *slot, Active *a) {
  GlHMember gm[MAX_GROUP_MEMBERS];
  char unit[MAX_GROUP_MEMBERS][24];
  WlItemDims dims[MAX_GROUP_MEMBERS];
  int n = slot->count;
  // A custom unit on the LAST member (WidgetUnits): ONE unit text at the end, the members' own units hidden. It takes member 0's
  // icon box (so member 0 has no icon in front then).
  const char *gu = slot->count > 0 ? Units_get((uint8_t)alarm_list_of(pos), (uint8_t)idx, (uint8_t)(slot->count - 1)) : NULL;
  a->group_unit = (gu && gu[0]) ? gu : NULL;
  int gu_w = 0, gu_h = 0;
  if (a->group_unit) { WidgetUnit_measure(a->group_unit, &gu_w, &gu_h); }
  for (int m = 0; m < n; m++) {
    Member *mm = &a->list[m];
    make_member(pos, slot, idx, m, m == 0, false, mm);
    bool is_unit = mm->size.icon_w > 0 && Widgets_unitText(&mm->ctx, unit[m], sizeof(unit[m]));
    gm[m].value_w = mm->size.value_w;
    if (a->group_unit) {
      gm[m].unit = a->group_unit;
      gm[m].unit_w = gu_w;
      gm[m].icon_w = 0;
      mm->size.icon_w = (int16_t)(m == 0 ? gu_w : 0);
      mm->size.icon_h = (int16_t)(m == 0 ? gu_h : 0);
      mm->size.unit_inline = m == 0 && WidgetUnit_isInline(a->group_unit);
      mm->size.unit_desc = mm->size.unit_inline && wl_text_has_descender(a->group_unit);
      mm->dims = dims_of(&mm->ctx, &mm->size, mm->head);
    } else {
      gm[m].unit = is_unit ? unit[m] : NULL;
      gm[m].unit_w = is_unit ? mm->size.icon_w : 0;
      gm[m].icon_w = (m == 0 && !is_unit) ? mm->size.icon_w : 0;
      if (m > 0 && !is_unit) {   // only member 0 has an icon in the row
        mm->size.icon_w = 0; mm->size.icon_h = 0; mm->size.unit_inline = false; mm->size.unit_desc = false;
        mm->dims = dims_of(&mm->ctx, &mm->size, NULL);
      }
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
  a->group_unit = NULL;
  if ((type == WL_GROUP_VSTACK || type == WL_GROUP_HSTACK) && s_pool_used + slot->count <= MEMBER_POOL) {
    a->list = &s_pool[s_pool_used];
    s_pool_used += slot->count;
    if (type == WL_GROUP_HSTACK) {
      resolve_hstack(pos, idx, slot, a);
    } else {
      WlItemDims dims[MAX_GROUP_MEMBERS];
      for (int m = 0; m < slot->count; m++) {
        make_member(pos, slot, idx, m, true, true, &a->list[m]);
        a->list[m].dims.stack = true;   // font-metric extent: a row never moves with its text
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
    make_member(pos, slot, idx, m, true, true, &mm);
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

// The alarm state and placement of one column (alarm_place.h): the slots are compacted in place, so
// Hidden-while-off slots take no space and a Blank slot keeps its measured size (hidden = draws nothing).
// A group's placement comes from the member that stands for it (the shown one; member 0 of a stack).
// Returns the new slot count.
static int apply_alarms(int pos, Active *col, int n) {
  ApIn in[MAX_WIDGET_SLOTS];
  uint8_t sig[MAX_WIDGET_SLOTS];
  ApOut out[MAX_WIDGET_SLOTS];
  uint8_t list = (uint8_t)alarm_list_of(pos);
  for (int i = 0; i < n; i++) {
    bool act = false;
    sig[i] = 0;
    uint8_t lead = col[i].kind == A_SINGLE ? col[i].shown : 0;   // the member whose alarm places the slot
    if (!Alarms_info(list, (uint8_t)i, lead, &sig[i], &act)) { sig[i] = 0; act = false; }
    in[i].place = AlarmCalc_place(sig[i]);
    in[i].active = act;
  }
  AlarmPlace_resolve(in, n, out);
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
  p.rv = mem->rv;
  {
    char unit[24];
    p.is_unit = p.has_icon && !Widgets_iconOnTop(&mem->ctx) && Widgets_unitText(&mem->ctx, unit, sizeof(unit));
  }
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
  WlItemDims dims[MAX_GROUP_MEMBERS];
  int16_t ink[MAX_GROUP_MEMBERS], base;
  for (int i = 0; i < a->n; i++) { dims[i] = a->list[i].dims; }
  gl_hstack_ink_tops(dims, a->n, slot_h, ink, &base);   // every value on one baseline
  int delim_h = wl_metrics(a->list[0].ctx.font)->digit_h;
  for (int i = 0; i < a->n; i++) {
    const Member *mem = &a->list[i];
    WlVPlace vp;
    wl_place_v(&mem->dims, slot_h, &vp);
    int shift = ink[i] - vp.ink_top;   // the member's icon / unit / header move with its value
    vp.ink_top = (int16_t)(vp.ink_top + shift);
    vp.icon_top = (int16_t)(vp.icon_top + shift);
    vp.head_top = (int16_t)(vp.head_top + shift);
    Placed p;
    memset(&p, 0, sizeof(p));
    p.ctx = mem->ctx;
    p.highlight = mem->highlight && !a->hidden;
    p.hidden = a->hidden;
    p.has_value = mem->size.value_w > 0;
    p.rv = mem->rv;
    p.value_box = GRect(x0 + hl->value_x[i], slot_top + vp.ink_top, mem->size.value_w, mem->size.ink_h);
    int ix = -1;   // member 0's front icon, or the member's own unit after its value (not when the unit is shared)
    if (i == 0 && a->front_icon) { ix = hl->icon_x; }
    else if (!hl->unit_once && mem->size.icon_w > 0) { ix = hl->unit_x[i]; }
    if (ix >= 0 && mem->size.icon_w > 0) {
      p.has_icon = true;
      p.is_unit = !(i == 0 && a->front_icon);   // member 0's front icon is graphical; every other icon here is a unit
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
      d.value_box = GRect(x0 + hl->delim_x[i], slot_top + base - delim_h, a->delim_w, delim_h);
      push(&d, slot_top, slot_h);
    }
  }
  if (hl->unit_once && a->list[0].size.icon_w > 0) {   // the shared unit, drawn by member 0
    const Member *mem = &a->list[0];
    WlVPlace vp;
    wl_place_v(&mem->dims, slot_h, &vp);
    int shift = ink[0] - vp.ink_top;
    vp.icon_top = (int16_t)(vp.icon_top + shift);
    Placed u;
    memset(&u, 0, sizeof(u));
    u.ctx = mem->ctx;
    if (a->group_unit) { u.ctx.unit_text = a->group_unit; u.ctx.unit_group = true; }   // the group's text, drawn as a unit whatever member 0 is
    u.hidden = a->hidden;
    u.has_icon = true;
    u.is_unit = true;
    u.rv = mem->rv;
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
  for (int c = 0; c < WIDGET_POS_COUNT; c++) { n[c] = apply_alarms(c, col[c], n[c]); }
  place_column(col[0], n[0], WIDGET_POS_LEFT, bounds);
  place_column(col[1], n[1], WIDGET_POS_RIGHT, bounds);

  place_column(col[2], n[2], WIDGET_POS_CENTER, bounds);
}

// Where the unit / header of a placed item is drawn this frame (the shake reveal, reveal_calc.h).
static RvDraw head_draw(const Placed *p) {
  return rv_decide(settings.revealOnShake != 0, (p->rv & REVEAL_HEADER) != 0, Reveal_active());
}
static RvDraw unit_draw(const Placed *p) {
  return p->is_unit ? rv_decide(settings.revealOnShake != 0, (p->rv & REVEAL_UNIT) != 0, Reveal_active()) : RV_BELOW;
}

void WidgetLayer_drawIcons(GContext *ctx) {
  // the headers, in the foreground colour and unshadowed (the alarm colours are for the value only); a header or unit
  // that shows only on a shake, or is revealed (drawn above the hands by WidgetLayer_drawValues), is not drawn here
  graphics_context_set_text_color(ctx, theme.timeColor);
  for (int i = 0; i < s_placed_count; i++) {
    const Placed *p = &s_placed[i];
    if (!p->hidden && p->head && head_draw(p) == RV_BELOW) {
      WidgetText_drawAtBaseline(ctx, p->head->text, p->head->font, p->head_box.origin.x,
                                p->head_box.origin.y + wl_header_baseline(p->head->font, p->head->text));
    }
  }
  for (int i = 0; i < s_placed_count; i++) {
    const Placed *p = &s_placed[i];
    // the highlight covers only the value, so an icon / unit beside it stays below the hands as usual
    if (!p->hidden && p->has_icon && !Widgets_iconOnTop(&p->ctx) && unit_draw(p) == RV_BELOW) { Widgets_get(p->ctx.id)->draw_icon(ctx, &p->ctx, p->icon_box); }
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

// The highlight of a line graph: the rectangle without its plot (the ticks' area and the pad around it).
static void fill_frame(GContext *ctx, GRect r, GRect plot) {
  grect_clip(&plot, &r);
  const int top = plot.origin.y - r.origin.y, left = plot.origin.x - r.origin.x;
  const int bottom = r.size.h - top - plot.size.h, right = r.size.w - left - plot.size.w;
  graphics_fill_rect(ctx, GRect(r.origin.x, r.origin.y, r.size.w, top), HIGHLIGHT_RADIUS, GCornersTop);
  graphics_fill_rect(ctx, GRect(r.origin.x, plot.origin.y + plot.size.h, r.size.w, bottom), HIGHLIGHT_RADIUS, GCornersBottom);
  graphics_fill_rect(ctx, GRect(r.origin.x, plot.origin.y, left, plot.size.h), 0, GCornerNone);
  graphics_fill_rect(ctx, GRect(plot.origin.x + plot.size.w, plot.origin.y, right, plot.size.h), 0, GCornerNone);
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
    const GRect r = highlight_rect(&s_placed[i], s_bounds);
    GRect plot;
    if (s_placed[i].has_value && Widgets_graphPlot(&s_placed[i].ctx, s_placed[i].value_box, &plot)) {
      fill_frame(ctx, r, plot);
    } else {
      graphics_fill_rect(ctx, r, HIGHLIGHT_RADIUS, GCornersAll);
    }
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
  // The reveal: every unit and header (the "only on shake" ones and the always-on ones) above the hands and the values,
  // in the face colours with the theme-background shadow of a value.
  for (int i = 0; i < s_placed_count; i++) {
    const Placed *p = &s_placed[i];
    if (p->hidden) { continue; }
    WidgetText_setShadowScene(&s_scene, i);
    if (p->head && head_draw(p) == RV_ABOVE) {
      WidgetText_drawShadowedAtBaseline(ctx, p->head->text, p->head->font, p->head_box.origin.x,
                                        p->head_box.origin.y + wl_header_baseline(p->head->font, p->head->text),
                                        theme.timeColor, theme.timeBgColor);
    }
    if (p->has_icon && p->is_unit && unit_draw(p) == RV_ABOVE) {
      char unit[24];
      if (Widgets_unitText(&p->ctx, unit, sizeof(unit))) {
        WidgetUnit_drawShadowed(ctx, unit, p->icon_box, theme.timeColor, theme.timeBgColor);
      }
    }
  }
  WidgetText_setShadowScene(NULL, 0);
}
