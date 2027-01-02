/* Stremio Claude: the accounts remembered on this device (see accounts.h) */
#include "core/accounts.h"
#include "core/profiles.h"
#include "core/store.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* stremio.c's side: the key ended at Stremio, and today's sign-out (its profiles parked, Trakt let go) */
void sb_key_end(const char *authKey);
void sb_forget_local(void);

static unsigned gen = 1; static char forgot[64];
static void (*changeFn[8])(void), (*leaveFn[8])(void); static int nchange, nleave;
unsigned acct_gen(void) { return gen; }
void acct_on_change(void (*f)(void)) { if (nchange < 8) changeFn[nchange++] = f; }
void acct_on_leave(void (*f)(void)) { if (nleave < 8) leaveFn[nleave++] = f; }
static void leaving(void) { for (int i = 0; i < nleave; i++) leaveFn[i](); }
static void changed(void) { gen++; for (int i = 0; i < nchange; i++) changeFn[i](); profiles_run_hooks(); }

/* ---- the list: { "list": [ { id, mail, name, pin, tag, s, p } ] }, the device's ---- */
static const char *js(const cJSON *o, const char *k) { const cJSON *v = cJSON_GetObjectItemCaseSensitive(o, k); return cJSON_IsString(v) && v->valuestring ? v->valuestring : ""; }
static cJSON *list(void) { cJSON *l = cJSON_GetObjectItemCaseSensitive(store_root_node("accounts"), "list"); return cJSON_IsArray(l) ? l : NULL; }
static void touch(void) { store_root_set_node("accounts", store_root_node("accounts")); }
int acct_count(void) { return cJSON_GetArraySize(list()); }
static cJSON *node_of(const char *id) { cJSON *e, *l = list(); if (id && *id && l) cJSON_ArrayForEach(e, l) if (!strcmp(js(e, "id"), id)) return e; return NULL; }
static const Acct *read_one(const cJSON *e, Acct *a) { if (!e) return NULL; memset(a, 0, sizeof *a);
  snprintf(a->id, sizeof a->id, "%s", js(e, "id")); snprintf(a->mail, sizeof a->mail, "%s", js(e, "mail")); snprintf(a->name, sizeof a->name, "%s", js(e, "name")); snprintf(a->pin, sizeof a->pin, "%s", js(e, "pin")); snprintf(a->tag, sizeof a->tag, "%s", js(e, "tag"));
  const cJSON *s = cJSON_GetObjectItemCaseSensitive(e, "s"), *p = cJSON_GetObjectItemCaseSensitive(e, "p"); a->seed = cJSON_IsNumber(s) ? (unsigned)s->valuedouble : 0; a->pal = cJSON_IsNumber(p) ? (int)p->valuedouble : 0; return a; }
const Acct *acct_at(int i) { static Acct a[ACCT_MAX]; cJSON *l = list(); return i < 0 || i >= ACCT_MAX || i >= cJSON_GetArraySize(l) ? NULL : read_one(cJSON_GetArrayItem(l, i), &a[i]); }
const Acct *acct_get(const char *id) { static Acct a; return read_one(node_of(id), &a); }
static const char *user_id(void) { return js(store_root_node("user"), "_id"); } /* (who the data here is, signed in or its session over) */
const char *acct_active(void) { return store_root_get("authKey", NULL) ? user_id() : ""; }
static void put_s(cJSON *o, const char *k, const char *v) { char b[256]; snprintf(b, sizeof b, "%s", v ? v : ""); cJSON_DeleteItemFromObjectCaseSensitive(o, k); if (b[0]) cJSON_AddStringToObject(o, k, b); }
static void put_n(cJSON *o, const char *k, double v) { cJSON_DeleteItemFromObjectCaseSensitive(o, k); cJSON_AddNumberToObject(o, k, v); }
void acct_remember(void) {
  const char *id = user_id(); if (!*id || strlen(id) >= 64 || strpbrk(id, "/\\.")) return; /* (it names a file) */
  cJSON *e = node_of(id);
  if (!e) { if (acct_count() >= ACCT_MAX) return; if (!list()) { cJSON *o = cJSON_CreateObject(); cJSON_AddItemToObject(o, "list", cJSON_CreateArray()); store_root_set_node("accounts", o); }
    e = cJSON_CreateObject(); cJSON_AddStringToObject(e, "id", id); cJSON_AddItemToArray(list(), e); fprintf(stderr, "[accounts] remembered (%d now)\n", acct_count()); }
  put_s(e, "mail", js(store_root_node("user"), "email")); put_s(e, "tag", store_root_get("acctTag", ""));
  const Profile *m = profiles_on() ? profiles_get(PROF_MAIN) : NULL; if (m) { put_s(e, "name", m->name); put_n(e, "s", m->seed); put_n(e, "p", m->pal); }
  touch(); }

int acct_set_pin(const char *id, const char *pin4) { cJSON *e = node_of(id); char p[80]; if (!e || !profiles_pin_make(pin4, p, sizeof p)) return 0; put_s(e, "pin", p); touch(); store_commit(); return 1; }
int acct_check_pin(const char *id, const char *pin4) { const Acct *a = acct_get(id); return a && a->pin[0] && profiles_pin_match(a->pin, pin4); }
int acct_needs_pin(void) { const char *id = acct_active(); const Acct *a; return *id && acct_count() > 1 && (a = acct_get(id)) && !a->pin[0]; }
void acct_forgot(const char *id) { snprintf(forgot, sizeof forgot, "%s", id ? id : ""); }

/* ---- what is the account's ---- */
static int is_acct_key(const char *k) { static const char *const K[] = { "authKey", "user", "addons", "profiles", "oldProfiles", "parentPin", "incognito", "carrySent", "acctTag", NULL };
  if (!k) return 0; for (int i = 0; K[i]; i++) if (!strcmp(K[i], k)) return 1;
  return store_is_person_key(k) || !strncmp(k, "profile-", 8); } /* (the main profile's own keys live in the root; profile-: a library from before 1.6 not brought over yet) */
static int is_pref(const char *k) { return store_is_person_pref(k) && strcmp(k, "homeLayout"); } /* (language, subtitles...: a new account starts with the device's) */
static void path_of(const char *id, char *out, size_t cap) { snprintf(out, cap, "%s/account-%s.json", store_data_dir(), id); }
static cJSON *read_acct(const char *id) { char f[1300]; path_of(id, f, sizeof f); int bad = 0; cJSON *j = store_read_json(f, &bad); if (!cJSON_IsObject(j) || strcmp(js(cJSON_GetObjectItemCaseSensitive(j, "user"), "_id"), id)) { cJSON_Delete(j); return NULL; } return j; }
int acct_ready(const char *id) { if (*user_id() && !strcmp(user_id(), id ? id : "-")) return *acct_active() != 0; /* (the one whose things are here: its own key, never one left in an older file) */ if (!node_of(id)) return 0; cJSON *j = read_acct(id); int r = j && *js(j, "authKey"); cJSON_Delete(j); return r; }

/* the one here to its file; the root left without it (the preferences stay as the device's). 0: not written, as it was */
static int put_away(void) {
  char id[64]; snprintf(id, sizeof id, "%s", user_id()); if (!*id) { cJSON_Delete(store_root_take(is_acct_key)); return 1; }
  acct_remember(); if (!node_of(id)) return 0;
  store_flush(); store_person_attach(NULL, NULL); store_writes_wait(); /* (an extra profile's own file, whole, first) */
  cJSON *o = store_root_take(is_acct_key); char f[1300]; path_of(id, f, sizeof f);
  if (!store_write_json_sync(f, o)) { store_root_put(o); profiles_account_enter(id); fprintf(stderr, "[accounts] the account could not be put away: nothing changed\n"); return 0; }
  const cJSON *e; cJSON_ArrayForEach(e, o) if (is_pref(e->string) && cJSON_IsString(e)) store_root_set(e->string, e->valuestring);
  cJSON_Delete(o); profiles_account_drop(); return 1; }
/* the root with no account: only the preferences stay, as the device's */
static void empty_root(void) { store_person_attach(NULL, NULL); cJSON *x = store_root_take(is_acct_key); const cJSON *e; cJSON_ArrayForEach(e, x) if (is_pref(e->string) && cJSON_IsString(e)) store_root_set(e->string, e->valuestring); cJSON_Delete(x); }
/* this one's things into the root, in place of whatever of an account is there */
static void bring(cJSON *o) { cJSON_Delete(store_root_take(is_acct_key)); store_root_put(o); }

int acct_leave(void) { if (!*user_id()) return 1; leaving(); if (!put_away()) return 0; store_commit(); changed(); fprintf(stderr, "[accounts] put away: nobody signed in\n"); return 1; }
int acct_use(const char *id0) {
  char id[64]; snprintf(id, sizeof id, "%s", id0 ? id0 : ""); if (*id && !strcmp(acct_active(), id)) return 1;
  if (!node_of(id) || !strcmp(user_id(), id)) return -1; /* (its session over, its things still here: its file is older) */ cJSON *o = read_acct(id); if (!o || !*js(o, "authKey")) { cJSON_Delete(o); return -1; }
  leaving(); if (!put_away()) { cJSON_Delete(o); return 0; }
  bring(o); store_commit(); /* (the one moment it changes on disk: state.json, whole) */
  profiles_account_enter(id); changed(); fprintf(stderr, "[accounts] another account in use\n"); return 1; }

int acct_signed_in(const cJSON *user, const char *authKey) {
  char id[64], key[256]; snprintf(id, sizeof id, "%s", js(user, "_id")); snprintf(key, sizeof key, "%s", authKey ? authKey : ""); if (!*id || !*key) return 0;
  cJSON *u = cJSON_Duplicate(user, 1); int other = strcmp(user_id(), id) != 0;
  if (other) { leaving();
    if (*user_id()) { if (node_of(user_id())) { if (!put_away()) { cJSON_Delete(u); return 0; } } else sb_forget_local(); } /* (one never remembered: signed out, as always) */
    cJSON *o = node_of(id) ? read_acct(id) : NULL;
    if (o) bring(o); else { empty_root();
      const Acct *a = acct_get(id); const char *tag = a ? a->tag : acct_count() ? id : ""; if (*tag) store_root_set("acctTag", tag); } } /* (the first one keeps the files' names as they always were) */
  store_root_set("authKey", key); store_root_set_node("user", u);
  profiles_account_enter(id);
  if (acct_count()) acct_remember();
  if (!strcmp(forgot, id)) { cJSON *e = node_of(id); if (e) { put_s(e, "pin", NULL); touch(); } } forgot[0] = 0;
  store_commit(); if (other) changed(); return 1; }

static void rm_named(const char *base, const char *tag) { char n[200], f[1400]; const char *dot = strrchr(base, '.'); if (*tag) snprintf(n, sizeof n, "%.*s-acct-%s%s", (int)(dot - base), base, tag, dot); else snprintf(n, sizeof n, "%s", base);
  snprintf(f, sizeof f, "%s/%s", store_data_dir(), n); store_remove_file(f); }
void acct_remove(const char *id0) {
  char id[64], tag[72] = ""; snprintf(id, sizeof id, "%s", id0 ? id0 : ""); if (!*id) return; int mine = !strcmp(user_id(), id); const Acct *a = acct_get(id); if (a) snprintf(tag, sizeof tag, "%s", a->tag); else if (mine) snprintf(tag, sizeof tag, "%s", store_root_get("acctTag", ""));
  if (mine) { leaving(); const char *k = store_root_get("authKey", NULL); if (k) sb_key_end(k); sb_forget_local(); empty_root(); } else { cJSON *j = read_acct(id); if (j && *js(j, "authKey")) sb_key_end(js(j, "authKey")); cJSON_Delete(j); }
  cJSON *l = list(), *e; int i = 0; if (l) cJSON_ArrayForEach(e, l) { if (!strcmp(js(e, "id"), id)) { cJSON_DeleteItemFromArray(l, i); break; } i++; }
  if (l && !cJSON_GetArraySize(l)) store_root_remove("accounts"); else if (l) touch();
  store_commit(); /* (off the list first: cut short here, only files nobody names are left) */
  char f[1300]; path_of(id, f, sizeof f); store_remove_file(f); rm_named("trakt.auth", tag); rm_named("trakt-watched.json", tag); rm_named("mdblist.key", tag); profiles_account_purge(id);
  if (mine) changed(); fprintf(stderr, "[accounts] one removed from this device (%d left)\n", acct_count()); }
