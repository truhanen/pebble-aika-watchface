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

// One slot as shown right now: the active member, its size, and the height the slot
// reserves (the tallest member, so the column does not reflow as a group rotates).
typedef struct {
  WidgetCtx ctx;
  WidgetSize size;
  int16_t slot_h;
  WlItemDims dims;   // of the active member
  bool highlight;    // the widget drawn here has an active alarm with the highlight signal
  bool hidden;       // Blank placement and the alarm is off: the slot stays, nothing is drawn
  const HeaderRec *head;   // the header above the value (headers.h), NULL = none; its size is in dims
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
} Placed;

_Static_assert(MAX_WIDGET_SLOTS <= AP_MAX_SLOTS, "alarm_place.h holds one column");
#define MAX_PLACED (2 * MAX_WIDGET_SLOTS + 2)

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

// Height a widget reserves: everything it draws, descenders and the header included.
static int widget_height(const WidgetCtx *c, const WidgetSize *s, const HeaderRec *head) {
  WlItemDims d = dims_of(c, s, head);
  return wl_item_height(&d);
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

// idx = the slot's index in its list (the header records are keyed by it; a rotating group has none).
static void resolve_slot(int pos, int idx, const WidgetSlot *slot, int sod, Active *a) {
  int active = WidgetSlot_activeIndex(slot, sod);
  a->slot_h = 0;
  a->highlight = false;
  a->hidden = false;
  a->head = slot->count == 1 ? Headers_get((uint8_t)alarm_list_of(pos), (uint8_t)idx) : NULL;
  for (int m = 0; m < slot->count; m++) {
    WidgetCtx c;
    WidgetSize s;
    measure_member(pos, slot, m, -1, &c, &s);
    if (m == active) { a->ctx = c; a->size = s; a->dims = dims_of(&c, &s, a->head); }
    int h = widget_height(&c, &s, a->head);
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
  ApOut out[MAX_WIDGET_SLOTS];
  for (int i = 0; i < n; i++) {
    bool act = false;
    sig[i] = 0;
    if (!Alarms_info((uint8_t)alarm_list_of(pos), (uint8_t)i, &sig[i], &act)) { sig[i] = 0; act = false; }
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
      a.highlight = in[i].active && (sig[i] & ALARM_SIG_HIGHLIGHT);
    } else {   // AP_REPLACER
      int r = out[i].from;
      measure_member(pos, &slots[r], 0, a.ctx.font, &a.ctx, &a.size);
      a.head = Headers_get((uint8_t)alarm_list_of(pos), (uint8_t)r);
      a.dims = dims_of(&a.ctx, &a.size, a.head);
      int h = widget_height(&a.ctx, &a.size, a.head);
      if (h > a.slot_h) { a.slot_h = (int16_t)h; }
      a.highlight = (sig[r] & ALARM_SIG_HIGHLIGHT) != 0;   // a replacer is only shown while active
    }
    col[m++] = a;
  }
  return m;
}

// Place an item whose slot is slot_h high from slot_top (wl_place_v keeps everything it
// draws, descenders included, inside the slot; a widget without a value is centred as it is).
static void place(const Active *a, int pos, int screen_w, int slot_top, int slot_h) {
  if (s_placed_count >= MAX_PLACED) { return; }
  WlHPlace hp;
  wl_place_h((WlPosition)pos, screen_w, CF_STRIP_W, a->size.value_w, a->size.icon_w, &hp);
  WlVPlace vp;
  wl_place_v(&a->dims, slot_h, &vp);
  Placed *p = &s_placed[s_placed_count++];
  p->ctx = a->ctx;
  p->highlight = a->highlight && !a->hidden;
  p->hidden = a->hidden;
  p->has_value = a->size.value_w > 0;
  p->has_icon = a->size.icon_w > 0;
  p->value_box = GRect(hp.value_x, slot_top + vp.ink_top, a->size.value_w, a->size.ink_h);
  p->icon_box = GRect(hp.icon_x, slot_top + vp.icon_top, a->size.icon_w, a->size.icon_h);
  p->head = a->dims.head_h > 0 ? a->head : NULL;
  if (p->head) {
    p->head_box = GRect(wl_header_x((WlPosition)pos, screen_w, CF_STRIP_W, a->dims.head_w, a->size.value_w, a->size.icon_w, &hp),
                        slot_top + vp.head_top, a->dims.head_w, a->dims.head_h);
  }
  // The slot rect (everything the widget draws, see wl_place_v) is what other shadows must not touch.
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

// A highlighted item's header and its icon / unit beside the value are drawn after its highlight box (above
// it, in z-order only: the box is still around the value alone), the same condition as the fill.
static bool highlight_lifts(int i) {
  return s_placed[i].highlight && s_scene.item[i].used;
}
static bool highlight_covers_head(int i) {
  return highlight_lifts(i) && s_placed[i].head;
}

void WidgetLayer_drawIcons(GContext *ctx) {
  // the headers, in the foreground colour and unshadowed; a highlighted item's header is drawn in
  // WidgetLayer_drawValues instead, above its highlight box
  graphics_context_set_text_color(ctx, theme.timeColor);
  for (int i = 0; i < s_placed_count; i++) {
    const Placed *p = &s_placed[i];
    if (!p->hidden && p->head && !highlight_covers_head(i)) {
      WidgetText_drawAtBaseline(ctx, p->head->text, p->head->font, p->head_box.origin.x,
                                p->head_box.origin.y + wl_header_baseline(p->head->font));
    }
  }
  for (int i = 0; i < s_placed_count; i++) {
    const Placed *p = &s_placed[i];
    // an icon / unit beside the value, below the hands; a highlighted item's is drawn in WidgetLayer_drawValues, above its box
    if (!p->hidden && p->has_icon && !Widgets_iconOnTop(&p->ctx) && !highlight_lifts(i)) { Widgets_get(p->ctx.id)->draw_icon(ctx, &p->ctx, p->icon_box); }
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
  GRect b = highlight_box(p), h = p->head ? p->head_box : GRect(0, 0, 0, 0);
  WlRect r = wl_highlight_rect((WlRect){ b.origin.x, b.origin.y, b.size.w, b.size.h }, false,   // the header is not part of the box
                               (WlRect){ h.origin.x, h.origin.y, h.size.w, h.size.h },
                               bounds.size.w, bounds.size.h, CF_STRIP_W, HIGHLIGHT_PAD);
  return GRect(r.x, r.y, r.w, r.h);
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
    if (highlight_covers_head(i)) {   // above its box (z-order), in the foreground colour; unshadowed like every header
      graphics_context_set_text_color(ctx, theme.timeColor);
      WidgetText_drawAtBaseline(ctx, p->head->text, p->head->font, p->head_box.origin.x,
                                p->head_box.origin.y + wl_header_baseline(p->head->font));
    }
    if (highlight_lifts(i) && p->has_icon && !Widgets_iconOnTop(&p->ctx)) {   // the icon / unit beside the value, above the box, theme colours, unshadowed
      Widgets_get(p->ctx.id)->draw_icon(ctx, &p->ctx, p->icon_box);
    }
    WidgetText_setShadowScene(&s_scene, i);
    // alarm colours only on the highlighted part: the value, or an icon-only widget's icon
    Widgets_setAlarmColors(p->highlight);
    if (p->has_value) {
      Widgets_get(p->ctx.id)->draw_value(ctx, &p->ctx, p->value_box, GTextAlignmentLeft);
    }
    if (p->has_icon && Widgets_iconOnTop(&p->ctx)) {   // icon-only: above the hands, shadowed
      Widgets_get(p->ctx.id)->draw_icon(ctx, &p->ctx, p->icon_box);
    }
  }
  Widgets_setAlarmColors(false);
  WidgetText_setShadowScene(NULL, 0);
}
