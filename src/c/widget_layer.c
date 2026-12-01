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
#include "alarm_layout.h"
#include "theme.h"

// One slot as shown right now: the active member, its size, and the height the slot
// reserves (the tallest member, so the column does not reflow as a group rotates).
typedef struct {
  WidgetCtx ctx;
  WidgetSize size;
  int16_t slot_h;
  WlItemDims dims;   // of the active member
  bool highlight;    // the widget drawn here has an active alarm with the highlight signal
} Active;

// An item with its final boxes.
typedef struct {
  WidgetCtx ctx;
  GRect icon_box, value_box;
  bool has_icon, has_value;
  bool highlight;    // alarm colours on a rounded rectangle
} Placed;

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
}

static WlItemDims dims_of(const WidgetCtx *c, const WidgetSize *s) {
  WlItemDims d = { c->font, s->value_w, s->ink_h, s->icon_w, s->icon_h, s->unit_inline,
                   s->value_desc, s->unit_desc };
  return d;
}

// Height a widget reserves: everything it draws, descenders included.
static int widget_height(const WidgetCtx *c, const WidgetSize *s) {
  WlItemDims d = dims_of(c, s);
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

static void measure_member(int pos, const WidgetSlot *slot, int member, WidgetCtx *ctx, WidgetSize *size) {
  ctx->id = slot->members[member];
  ctx->font = (uint8_t)font_for(pos, slot->flags[member]);
  ctx->ident = (uint8_t)WidgetList_flagIdent(slot->flags[member]);
  Widgets_get(ctx->id)->measure(ctx, size);
}

static void resolve_slot(int pos, const WidgetSlot *slot, int sod, Active *a) {
  int active = WidgetSlot_activeIndex(slot, sod);
  a->slot_h = 0;
  a->highlight = false;
  for (int m = 0; m < slot->count; m++) {
    WidgetCtx c;
    WidgetSize s;
    measure_member(pos, slot, m, &c, &s);
    if (m == active) { a->ctx = c; a->size = s; a->dims = dims_of(&c, &s); }
    if (widget_height(&c, &s) > a->slot_h) { a->slot_h = (int16_t)widget_height(&c, &s); }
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

// The Replace rule (alarm_layout.h) on one column: inactive replacers drop out, an active one is
// drawn in the slot it took (that slot keeps its font and position; the widget's height may
// differ, so the slot's height does) or keeps a slot of its own. Compacts col in place, returns the new count.
static int apply_replace(int pos, Active *col, int n) {
  AlSlotIn in[MAX_WIDGET_SLOTS];
  uint8_t sig[MAX_WIDGET_SLOTS];
  bool act[MAX_WIDGET_SLOTS], has[MAX_WIDGET_SLOTS];
  bool any = false;
  for (int i = 0; i < n; i++) {
    const WidgetSlot *sl = &s_slots[pos][i];
    sig[i] = 0;
    act[i] = false;
    has[i] = Alarms_info((uint8_t)alarm_list_of(pos), (uint8_t)i, &sig[i], &act[i]);
    in[i].is_replacer = has[i] && (sig[i] & ALARM_SIG_REPLACE_ANY) != 0;   // (sanitize leaves only REPLACE_EMPTY)
    in[i].active = act[i];
    in[i].is_empty = sl->count == 1 && sl->members[0] == EMPTY;
    if (has[i]) { any = true; }
  }
  if (!any) { return n; }   // no alarm in this column
  int8_t out[MAX_WIDGET_SLOTS];
  AlarmLayout_resolve(in, n, out);
  int m = 0;
  for (int i = 0; i < n; i++) {
    int src = out[i];
    if (src == AL_HIDDEN) { continue; }
    Active a = col[i];
    if (src != i) {   // the replacer takes slot i, keeping its font (the old fallback semantics)
      WidgetCtx c;
      WidgetSize sz;
      measure_member(pos, &s_slots[pos][src], 0, &c, &sz);
      c.font = a.ctx.font;
      Widgets_get(c.id)->measure(&c, &sz);
      a.ctx = c;
      a.size = sz;
      a.dims = dims_of(&c, &sz);
      a.slot_h = (int16_t)widget_height(&c, &sz);
    }
    a.highlight = has[src] && act[src] && (sig[src] & ALARM_SIG_HIGHLIGHT);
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
  p->highlight = a->highlight;
  p->has_value = a->size.value_w > 0;
  p->has_icon = a->size.icon_w > 0;
  p->value_box = GRect(hp.value_x, slot_top + vp.ink_top, a->size.value_w, a->size.ink_h);
  p->icon_box = GRect(hp.icon_x, slot_top + vp.icon_top, a->size.icon_w, a->size.icon_h);
  // The slot rect (everything the widget draws, see wl_place_v) is what other shadows must not touch.
  SsItem *it = &s_scene.item[s_placed_count - 1];
  int x0 = 1000, x1 = -1000;
  if (p->has_value) { x0 = p->value_box.origin.x; x1 = x0 + p->value_box.size.w; }
  if (p->has_icon) {
    if (p->icon_box.origin.x < x0) { x0 = p->icon_box.origin.x; }
    if (p->icon_box.origin.x + p->icon_box.size.w > x1) { x1 = p->icon_box.origin.x + p->icon_box.size.w; }
  }
  it->used = p->has_value || p->has_icon;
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
  int shown = wl_column_visible(h, n, bottom - top, WL_MIN_COLUMN_GAP);
  if (n > 0 && shown == 0) { shown = 1; }
  wl_column_layout(h, n, top, bottom, WL_MIN_COLUMN_GAP, ys);
  for (int i = 0; i < shown; i++) {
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
    for (int i = 0; i < n[c]; i++) { resolve_slot(c, &s_slots[c][i], sod, &col[c][i]); }
  }
  for (int c = 0; c < WIDGET_POS_COUNT; c++) { n[c] = apply_replace(c, col[c], n[c]); }
  place_column(col[0], n[0], WIDGET_POS_LEFT, bounds);
  place_column(col[1], n[1], WIDGET_POS_RIGHT, bounds);

  place_column(col[2], n[2], WIDGET_POS_CENTER, bounds);
}

void WidgetLayer_drawIcons(GContext *ctx) {
  for (int i = 0; i < s_placed_count; i++) {
    const Placed *p = &s_placed[i];
    // the highlight covers only the value, so an icon / unit beside it stays below the hands as usual
    if (p->has_icon && !Widgets_iconOnTop(&p->ctx)) { Widgets_get(p->ctx.id)->draw_icon(ctx, &p->ctx, p->icon_box); }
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
