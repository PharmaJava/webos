/* Stremio Claude: the accounts' page (see accountsui.h). One list: the accounts, "Add another account", and Log out for
   the one in use; beside each of the others a bin takes it off this device. Nothing of an account is reached without
   its PIN, whoever is watching: a child's profile finds the same pad. */
#include "screens/accountsui.h"
#include "screens/pinpad.h"
#include "screens/whos.h"
#include "screens/player.h"
#include "screens/splash.h"
#include "screens/welcome.h"
#include "core/accounts.h"
#include "core/app.h"
#include "core/hit.h"
#include "core/i18n.h"
#include "core/keys.h"
#include "core/kids.h"
#include "core/profiles.h"
#include "core/stremio.h"
#include "core/store.h"
#include "core/json.h"
#include "core/sync.h"
#include "screens/board.h"
#include "ui/face.h"
#include "ui/gfx.h"
#include "ui/icon.h"
#include "ui/text.h"
#include "ui/widgets.h"
#include <math.h>
#include <stdio.h>
#include <string.h>

enum { R_ACCT, R_ADD, R_OUT };
static struct { int open, conf, sel, bin, csel; double at; char who[64]; Screen *prev; Nudge nudge; void (*then)(void); } A;
static Screen page;
#define RED RGB(0xff, 0x6b, 0x6b)

static int signed_in(void) { return acct_active()[0] != 0; }
static int nrows(void) { int n = acct_count(); return n + (n < ACCT_MAX) + signed_in(); }
static int row_kind(int i) { int n = acct_count(); return i < n ? R_ACCT : i == n && n < ACCT_MAX ? R_ADD : R_OUT; }
static int is_mine(int i) { const Acct *a = acct_at(i); return a && signed_in() && !strcmp(a->id, acct_active()); }
static int has_bin(int i) { return row_kind(i) == R_ACCT && !is_mine(i); }
static const char *label(const Acct *a) { static char b[64]; if (a->name[0]) { profiles_short(a->name, b, sizeof b); return b; } return a->mail[0] ? a->mail : T("Stremio account"); }

static void close_page(void) { if (!A.open) return; A.open = 0; if (app_overlay == &page) app_overlay = A.prev; A.prev = NULL; }
/* out of every page over the app: what comes next is another account's (or the sign-in) */
static void clear_way(void) { close_page(); whos_drop(); app_overlay = NULL; app_forget_back(); }
static void no_room(void) { toast(T("There is not enough room on this device"), 3500, NULL); }
static void to_login(void) { if (!acct_leave()) { no_room(); return; } clear_way(); board_invalidate(); if (SCR != SCR_LOGIN) app_go(SCR_LOGIN, NULL, 1); }
/* the other account's Home, behind the start screen, as at any start */
static void land(void) { clear_way(); board_invalidate(); app_splash_done = 0; splash_start(1, 0); topNav.idx = NAV_HOME; sync_restart(); app_go(SCR_HOME, NULL, 1); }
static void enter_now(void) {
  const Acct *a = acct_get(A.who); char nm[96] = ""; if (a) snprintf(nm, sizeof nm, "%s", label(a));
  int r = acct_use(A.who); if (r == 1) { land(); return; } if (!r) { no_room(); return; }
  toast(T1("Sign in again as {n}", "n", nm), 4000, NULL); to_login(); } /* (its session over at Stremio: once more with the account; its things are still here) */

/* ---- the PINs ---- */
static char pinOf[64], pinAlt[64]; /* whose PIN is asked (and, to take another off, the one in use's too) */
static int pin_right(const char *p, void *ud) { (void)ud; return acct_check_pin(pinOf, p) || (pinAlt[0] && acct_check_pin(pinAlt, p)); }
static void pin_done(int ok, void *ud) { (void)ud; void (*f)(void) = A.then; A.then = NULL; if (ok && f) f(); }
static void pin_forgot(void *ud) { (void)ud; acct_forgot(pinOf); toast(T("Sign in with the account to choose a new PIN"), 4500, NULL); to_login(); }
static void ask_pin(const char *of, const char *alt, void (*then)(void)) {
  snprintf(pinOf, sizeof pinOf, "%s", of); snprintf(pinAlt, sizeof pinAlt, "%s", alt ? alt : ""); A.then = then; const Acct *a = acct_get(of); char t[160]; snprintf(t, sizeof t, "%s", a ? label(a) : "");
  PinOwn o; memset(&o, 0, sizeof o); o.title = t; o.ask = "Enter this account's PIN"; o.check = pin_right; o.done = pin_done; o.forgot = pin_forgot; o.forgotLabel = "I forgot the PIN"; pin_ask_own(&o); }
static void pin_save(const char *p, void *ud) { (void)ud; if (acct_set_pin(pinOf, p)) toast(T("PIN saved"), 2000, NULL); }
static void make_pin(const char *of, int must, void (*then)(void)) {
  snprintf(pinOf, sizeof pinOf, "%s", of); pinAlt[0] = 0; A.then = then; const Acct *a = acct_get(of); char t[160]; snprintf(t, sizeof t, "%s", a ? label(a) : "");
  PinOwn o; memset(&o, 0, sizeof o); o.title = t; o.ask = "Choose a 4-digit PIN for this account"; o.save = pin_save; o.done = pin_done; o.must = must; pin_ask_own(&o); }

/* ---- what each row does ---- */
/* before the one in use is left, or taken off, by someone who may not be its owner */
static void parent_done(int ok, void *ud) { (void)ud; void (*f)(void) = A.then; A.then = NULL; if (ok && f) f(); }
static void guard(int always, void (*then)(void)) {
  const Acct *a = signed_in() ? acct_get(acct_active()) : NULL; int kid = kids_on(), other = !profiles_is_main() && profiles_locked(PROF_MAIN);
  if (!a) then();
  else if (a->pin[0]) { if (kid || other || always) ask_pin(a->id, NULL, then); else then(); }
  else if (kid && pin_is_set()) { A.then = then; pin_ask(PIN_CHECK, T("Parent PIN"), parent_done, NULL); }
  else if (other) { close_page(); whos_drop(); whos_lock_then(PROF_MAIN, then); }
  else then(); }
static void add_now(void) { const Acct *a = signed_in() ? acct_get(acct_active()) : NULL; if (a && !a->pin[0]) { make_pin(a->id, 0, to_login); return; } to_login(); } /* (from two accounts on, each has its PIN: this one's first) */
static void confirm_open(void) { if (!A.open) { Screen *pv = app_overlay; memset(&A.nudge, 0, sizeof A.nudge); A.open = 1; A.prev = pv; app_overlay = &page; } A.conf = 1; A.csel = 0; A.at = app_now(); }
static void remove_now(void) { int mine = !strcmp(A.who, acct_active()); acct_remove(A.who); A.conf = 0;
  if (mine) { clear_way(); board_invalidate(); if (SCR != SCR_LOGIN) app_go(SCR_LOGIN, NULL, 1); if (acct_count()) accts_open(); return; }
  if (A.sel >= nrows()) A.sel = nrows() - 1; A.bin = 0; if (!acct_count() && !signed_in()) close_page(); }
static void row_ok(int i) {
  if (row_kind(i) == R_ADD) { guard(0, add_now); return; }
  if (row_kind(i) == R_OUT) { snprintf(A.who, sizeof A.who, "%s", acct_active()); guard(1, confirm_open); return; }
  const Acct *a = acct_at(i); if (!a) return; if (is_mine(i)) { close_page(); return; }
  snprintf(A.who, sizeof A.who, "%s", a->id);
  if (!acct_ready(a->id) || !a->pin[0]) enter_now(); else ask_pin(a->id, NULL, enter_now); }
static void bin_ok(int i) { const Acct *a = acct_at(i); if (!a || !has_bin(i)) return; snprintf(A.who, sizeof A.who, "%s", a->id);
  const Acct *m = signed_in() ? acct_get(acct_active()) : NULL; char me[64] = ""; if (m && m->pin[0]) snprintf(me, sizeof me, "%s", m->id);
  a = acct_get(A.who); if (a && a->pin[0]) ask_pin(a->id, me, confirm_open); else confirm_open(); }

/* ---- keys ---- */
static int key(int k) {
  if (!A.open) { app_overlay = NULL; return 0; }
  int fwd = app_rtl() ? K_LEFT : K_RIGHT, bwd = app_rtl() ? K_RIGHT : K_LEFT;
  if (A.conf) { if (k == K_UP && A.csel) A.csel = 0; else if (k == K_DOWN && !A.csel) A.csel = 1; else if (k == K_BACK || (k == K_OK && !A.csel)) { A.conf = 0; A.at = app_now() - 1; } else if (k == K_OK) remove_now(); else nudge_start(&A.nudge, k); return 1; }
  if (k == K_BACK) { if (!signed_in() && SCR == SCR_LOGIN) { app_quit(); return 1; } close_page(); return 1; }
  if (k == K_UP && A.sel > 0) { A.sel--; A.bin = 0; } else if (k == K_DOWN && A.sel < nrows() - 1) { A.sel++; A.bin = 0; }
  else if (k == fwd && !A.bin && has_bin(A.sel)) A.bin = 1; else if (k == bwd && A.bin) A.bin = 0;
  else if (k == K_OK) { if (A.bin) bin_ok(A.sel); else row_ok(A.sel); }
  else nudge_start(&A.nudge, k);
  return 1; }
static void tick(float dt) { nudge_tick(&A.nudge, dt); }

/* ---- drawing ---- */
static void f_row(int i, int b) { if (!A.open) return; if (A.conf) A.csel = i; else { A.sel = i; A.bin = b; } }
static void p_row(int i, int b) { if (!A.open) return; f_row(i, b); if (A.conf) { if (i) remove_now(); else A.conf = 0; } else if (b) bin_ok(i); else row_ok(i); }
static void p_close(int a, int b) { (void)a; (void)b; if (A.conf) key(K_BACK); else close_page(); }
static void row_box(float x, float y, float w, float h, int on, uint32_t tint) { gfx_rrect(x, y, w, h, h / 2, on ? col_alpha(tint, 0.34f) : WHITE_A(15)); if (on) gfx_ring(x, y, w, h, h / 2, 2, tint); }
static void draw(void) {
  if (!A.open) return; float k = clampf((float)((app_now() - A.at) / 0.25), 0, 1), cw = fminf(900, SB_W - (SB_W < 1300 ? 48 : 80)); int rtl = app_rtl();
  gfx_opacity_push(A.conf ? 1 : k); gfx_rect(0, 0, SB_W, SB_H, PAGE | 0xff000000u); gfx_rect(0, 0, SB_W, SB_H, col_alpha(ACC, 0.07f));
  int al = rtl ? ALIGN_RIGHT : ALIGN_LEFT; uint32_t hi = ACC2 | 0xff000000u;
  if (A.conf) { const Acct *a = acct_get(A.who); const cJSON *u = a ? NULL : store_node("user"); char t[260]; snprintf(t, sizeof t, "%s", T1("Remove {n} from this device?", "n", a ? label(a) : js_str(u, "email", "")));
    float y = SB_H / 2 - 250; text_draw(t, SB_W / 2, y, 44, 800, WHITE_A(255), -0.4f, SB_W - 80, ALIGN_CENTER); y += 84;
    text_draw_wrapped(T("Its addons, profiles and history kept here are deleted. Your Stremio account itself stays as it is."), SB_W / 2, y, cw, 4, 28, 500, WHITE_A(190), 0, ALIGN_CENTER, 40); y += 190;
    float w = fminf(520, cw); for (int i = 0; i < 2; i++, y += 104) { int on = A.csel == i; float x = SB_W / 2 - w / 2 + (on ? nudge_x(&A.nudge) : 0); hit_add(x, y, w, 88, f_row, p_row, i, 0); row_box(x, y, w, 88, on, i ? RED : hi);
      text_draw(i ? T("Remove") : T("Cancel"), SB_W / 2, y + 44 - text_line_height(32) / 2.0f, 32, 700, i ? RED : WHITE_A(255), 0, w - 60, ALIGN_CENTER); }
    gfx_opacity_pop(); return; }
  int n = nrows(); float gap = 14, head = 190, rh = fminf(104, (SB_H - head - 60) / (float)n - gap), y = (SB_H - head - n * (rh + gap)) / 2; if (y < 20) y = 20; float x0 = SB_W / 2 - cw / 2;
  int slim = SB_W < 1300, ts = slim ? 38 : 56, ss = slim ? 19 : 23; /* (a phone: the words a size down, so they fit) */
  text_draw(T("Stremio accounts"), SB_W / 2, y + (slim ? 4 : 0), ts, 800, WHITE_A(255), -0.5f, SB_W - (slim ? 220 : 200), ALIGN_CENTER);
  if (slim) text_draw_wrapped(T("Each with its own addons, profiles and history"), SB_W / 2, y + 74, SB_W - 120, 2, 24, 500, WHITE_A(170), 0, ALIGN_CENTER, 32); else text_draw(T("Each with its own addons, profiles and history"), SB_W / 2, y + 84, 26, 500, WHITE_A(170), 0, SB_W - 80, ALIGN_CENTER);
  y += head - 30;
  if (slim) { float cx = rtl ? SB_W - 70 : 70, cy = y - head + 60; hit_act(cx - 50, cy - 50, 100, 100, p_close, 0, 0); gfx_circle(cx, cy, 34, WHITE_A(22)); text_draw("\xc3\x97", cx, cy - text_line_height(44) / 2.0f, 44, 500, WHITE_A(230), 0, 0, ALIGN_CENTER); } /* (a touch screen: a way out to touch) */
  for (int i = 0; i < n; i++, y += rh + gap) { int kd = row_kind(i), on = A.sel == i && !A.bin, bin = has_bin(i); float bw = bin ? rh + 14 : 0, w = cw - bw, x = (rtl ? x0 + bw : x0) + (on ? nudge_x(&A.nudge) : 0), cy = y + rh / 2, d = rh * 0.66f, pad = (rh - d) / 2, tx = rtl ? x + w - pad - d - 24 : x + pad + d + 24;
    float fcx = rtl ? x + w - pad - d / 2 : x + pad + d / 2; uint32_t red = RED;
    hit_add(x, y, w, rh, f_row, p_row, i, 0); row_box(x, y, w, rh, on, kd == R_OUT ? red : hi);
    if (kd == R_ACCT) { const Acct *a = acct_at(i); if (!a) continue; face_draw(a->seed, a->pal, fcx, cy, d, NULL, 1); int mine = is_mine(i);
      float ex = rtl ? x + 36 : x + w - 36, room = w - d - 2 * pad - 80; if (mine) { const char *s = T("In use"); text_draw(s, ex, cy - text_line_height(26) / 2.0f, 26, 700, ACC3 | 0xff000000u, 0, 0, rtl ? ALIGN_LEFT : ALIGN_RIGHT); room -= text_width(s, 26, 700, 0) + 20; } else if (a->pin[0]) { icon_draw("pf_lock", rtl ? ex : ex - 30, cy - 15, 30, WHITE_A(190)); room -= 50; }
      const char *nm = label(a); int two = a->mail[0] && strcmp(nm, a->mail); float h1 = text_line_height(32), h2 = two ? text_line_height(ss) : 0, ty = cy - (h1 + h2) / 2; text_draw(nm, tx, ty, 32, 700, WHITE_A(255), 0, room, al); if (two) text_draw(a->mail, tx, ty + h1, ss, 500, WHITE_A(160), 0, room, al);
      if (bin) { float bx = rtl ? x0 : x0 + cw - rh; int bo = A.sel == i && A.bin; if (bo) bx += nudge_x(&A.nudge); hit_add(bx, y, rh, rh, f_row, p_row, i, 1); row_box(bx, y, rh, rh, bo, red); icon_draw("pf_delete", bx + rh / 2 - 17, cy - 17, 34, bo ? red : WHITE_A(150)); } }
    else { const char *t = kd == R_ADD ? T("Add another account") : T("Log out"), *s = kd == R_ADD ? T("Signed in once; after that, only its PIN") : T("Removes this account from this device"); uint32_t c = kd == R_ADD ? WHITE_A(235) : red;
      if (kd == R_ADD) { gfx_ring(fcx - d / 2, cy - d / 2, d, d, d / 2, 3, WHITE_A(120)); gfx_rect(fcx - 13, cy - 2, 26, 4, c); gfx_rect(fcx - 2, cy - 13, 4, 26, c); } else icon_draw("set_out", fcx - 18, cy - 18, 36, c);
      float h1 = text_line_height(32), h2 = text_line_height(ss), ty = cy - (h1 + h2) / 2, room = w - d - 2 * pad - (slim ? 44 : 60); text_draw(t, tx, ty, 32, 700, c, 0, room, al); text_draw(s, tx, ty + h1, ss, 500, WHITE_A(150), 0, room, al); } }
  gfx_opacity_pop(); }
static int origin(float *x, float *y) { *x = A.bin ? 1400 : 900; *y = A.conf ? 600 + A.csel * 100 : 300 + A.sel * 118; return 1; }
static Screen page = { NULL, NULL, key, tick, draw, NULL, NULL, NULL, origin, NULL };

void accts_open(void) {
  if (player_open() || profiles_switching()) return; acct_remember(); if (!acct_count() && !signed_in()) return;
  Screen *pv = app_overlay == &page ? A.prev : app_overlay; memset(&A, 0, sizeof A); A.open = 1; A.at = app_now(); A.prev = pv; app_overlay = &page;
  for (int i = 0; i < nrows(); i++) if (!is_mine(i)) { A.sel = i; break; } /* (the first one there is to go to) */
#ifdef SB_PHONE
  A.sel = -1; /* (a finger points at nothing until it touches) */
#endif
}
int accts_is_open(void) { return A.open; }
void accts_tick(void) {
  static int asked; if (!asked) { asked = 1; if (SCR == SCR_LOGIN && acct_count()) accts_open(); }
  if (SCR != SCR_LOGIN && acct_needs_pin() && app_splash_done && !app_overlay && !player_open() && !welcome_is_open()) make_pin(acct_active(), 1, NULL); }
