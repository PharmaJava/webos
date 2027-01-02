/* tests/accounts: several Stremio accounts on one device (src/core/accounts.c): back and forth with nothing crossing
   over, the PINs, a file that cannot be written, the power gone just before and just after the switch, a session over,
   a forgotten PIN, one removed with everything of it, five at most, and a single account left exactly as it was */
#include <SDL2/SDL.h>
#include "core/accounts.h"
#include "core/profiles.h"
#include "core/store.h"
#include <dirent.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
Uint32 SDL_GetTicks(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (Uint32)(t.tv_sec * 1000 + t.tv_nsec / 1000000); }
void plat_thread_background(int n) { (void)n; }
static int fails, checks; static char dir[600], ended[200]; static int failWrite, dieBefore, dieAfter, nchg, nlv;
#define CHECK(c, what) do { checks++; if (!(c)) { fails++; printf("FAIL %s (line %d)\n", what, __LINE__); } } while (0)
/* stremio.c's side */
void sb_key_end(const char *k) { snprintf(ended, sizeof ended, "%s", k); }
void sb_forget_local(void) { profiles_account_leave(); static const char *const K[] = { "authKey", "user", "addons", "lib", "streams", "acctTag", NULL }; for (int i = 0; K[i]; i++) store_root_remove(K[i]); store_flush(); }
int __real_store_commit(void); int __wrap_store_commit(void) { if (dieBefore) _exit(7); int r = __real_store_commit(); if (dieAfter) _exit(8); return r; }
int __real_store_write_json_sync(const char *f, const cJSON *j); int __wrap_store_write_json_sync(const char *f, const cJSON *j) { return failWrite ? 0 : __real_store_write_json_sync(f, j); }
static void chg(void) { nchg++; } static void lv(void) { nlv++; }

static int has(const char *name) { char p[800]; snprintf(p, sizeof p, "%s/%s", dir, name); return access(p, F_OK) == 0; }
static void put(const char *name, const char *t) { char p[800]; snprintf(p, sizeof p, "%s/%s", dir, name); FILE *f = fopen(p, "w"); if (f) { fputs(t, f); fclose(f); } }
/* how many files of the data folder hold these words */
static int holding(const char *w) { char c[1400]; store_writes_wait(); snprintf(c, sizeof c, "grep -rlF -- '%s' %s 2>/dev/null | wc -l", w, dir); FILE *p = popen(c, "r"); int n = -1; if (p) { if (fscanf(p, "%d", &n) != 1) n = -1; pclose(p); } return n; }
static void wait_sw(void) { for (int i = 0; i < 400 && profiles_switching(); i++) { usleep(5000); profiles_tick(); } }
static void reboot(void) { store_flush(); store_writes_wait(); store_person_attach(NULL, NULL); store_init(dir); profiles_account_enter(store_root_get("authKey", NULL) ? acct_active() : ""); wait_sw(); }
static void fresh(void) { store_person_attach(NULL, NULL); char c[700]; snprintf(c, sizeof c, "rm -rf %s && mkdir -p %s", dir, dir); if (system(c)) {} store_init(dir); profiles_account_enter(""); }
static int sign(const char *id) { cJSON *u = cJSON_CreateObject(); char m[100], k[100]; snprintf(m, sizeof m, "%.5s@example.com", id); snprintf(k, sizeof k, "key-%s", id); cJSON_AddStringToObject(u, "_id", id); cJSON_AddStringToObject(u, "email", m); int r = acct_signed_in(u, k); cJSON_Delete(u); return r; }
static void one(const char *key, const char *in) { cJSON *l = cJSON_CreateObject(); cJSON_AddItemToObject(l, in, cJSON_CreateObject()); store_set_node(key, l); }
static int only(const char *key, const char *in) { const cJSON *l = store_node(key); return cJSON_GetArraySize(l) == 1 && cJSON_HasObjectItem(l, in); }
static void fill(const char *t) { one("lib", t); one("addons", t); one("cwHide", t); store_set("subsLang", t); store_set("incognito", t); char f[200]; profiles_person_file("trakt.auth", f, sizeof f); put(f, t); }
static int mine(const char *t) { char f[200], p[900], b[64] = ""; profiles_person_file("trakt.auth", f, sizeof f); snprintf(p, sizeof p, "%s/%s", dir, f); FILE *r = fopen(p, "r"); if (r) { if (!fgets(b, sizeof b, r)) b[0] = 0; fclose(r); }
  return only("lib", t) && only("addons", t) && only("cwHide", t) && !strcmp(store_get("subsLang", ""), t) && !strcmp(store_get("incognito", ""), t) && !strcmp(b, t); }
#define A "aaaaaaaa1111"
#define B "bbbbbbbb2222"
#define C "cccccccc3333"

static void test_single(void) {
  fresh(); CHECK(sign(A), "the first account signs in"); fill("AA"); CHECK(acct_count() == 0, "one account: no list"); CHECK(has("trakt.auth"), "its files keep their names");
  CHECK(sign(A), "the same one signs in again"); CHECK(mine("AA"), "with everything as it was"); CHECK(!acct_needs_pin(), "no PIN asked of a single account");
  CHECK(sign(B), "another, the first never remembered"); CHECK(!store_node("lib") && !store_node("addons"), "a clean start, as a log out"); CHECK(!strcmp(acct_active(), B), "in use"); }
static void three(void) {
  fresh(); sign(A); fill("AA"); acct_remember(); CHECK(acct_set_pin(A, "1111"), "A's PIN"); CHECK(!acct_set_pin(A, "11a1") && acct_check_pin(A, "1111") && !acct_check_pin(A, "1112"), "checked");
  store_set("castId", "feedfeed-00"); store_set("uiLang", "es");
  CHECK(acct_leave(), "A put away"); CHECK(!*acct_active() && !store_node("lib") && !store_node("addons") && !store_root_node("user"), "nothing of A in the store"); CHECK(!strcmp(store_get("uiLang", ""), "es"), "the language stays the TV's");
  CHECK(sign(B), "B signs in"); CHECK(!store_node("lib") && !store_node("cwHide"), "B starts empty"); fill("BB"); CHECK(acct_count() == 2 && acct_needs_pin(), "two: B needs its PIN"); acct_set_pin(B, "2222"); CHECK(!acct_needs_pin(), "made");
  CHECK(acct_leave(), "B put away"); CHECK(sign(C), "C signs in"); fill("CC"); acct_set_pin(C, "3333"); CHECK(acct_count() == 3, "three"); }
static void test_round(void) {
  three(); int g = nchg; unsigned gen = acct_gen();
  const char *id[] = { A, B, C }, *t[] = { "AA", "BB", "CC" }; static const int seq[] = { 0, 1, 2, 1, 0, 2, 0, 1, 0, 0, 2, 1 };
  for (int i = 0; i < 12; i++) { int k = seq[i]; CHECK(acct_use(id[k]) == 1, "switch"); CHECK(!strcmp(acct_active(), id[k]) && mine(t[k]), "all its own, nothing of another's"); if (i % 3 == 2) { reboot(); CHECK(!strcmp(acct_active(), id[k]) && mine(t[k]), "the same after a restart"); } }
  CHECK(nchg - g == 11 && acct_gen() != gen && nlv > 0, "told of each change, none when it is the one in use"); CHECK(!strcmp(store_get("castId", ""), "feedfeed-00") && acct_count() == 3, "the device's own things stay");
  CHECK(!strcmp(store_root_get("authKey", ""), "key-" B), "with its own session"); CHECK(acct_ready(A) && acct_ready(B) && acct_ready(C), "every session kept"); }
static void test_profiles(void) { /* an extra profile (a child's) in A, left in use */
  three(); acct_use(A); char kid[12]; CHECK(profiles_add("Leo", 5, 2, kid, sizeof kid), "a child's profile in A"); profiles_set_kids(kid, 1); CHECK(profiles_use(kid), "used"); wait_sw(); one("lib", "KK"); profiles_set_kids_int(kid, "Limit", 60);
  char kf[1300]; profiles_file_of(kid, kf, sizeof kf);
  CHECK(acct_use(B) == 1, "to B from the child's"); wait_sw(); CHECK(profiles_is_main() && profiles_count() == 1 && mine("BB"), "B's own, no child's profile");
  reboot(); CHECK(mine("BB"), "and after a restart"); CHECK(acct_use(A) == 1, "back to A"); wait_sw(); CHECK(profiles_count() == 2 && !strcmp(profiles_active(), kid) && profiles_kids(kid) && only("lib", "KK"), "the child's profile still on, with its library");
  profiles_use(PROF_MAIN); wait_sw(); CHECK(mine("AA"), "main's its own"); acct_use(C); wait_sw();
  acct_remove(A); CHECK(!strcmp(ended, "key-" A), "its session ended"); CHECK(access(kf, F_OK) != 0 && !has("account-" A ".json") && !has("trakt.auth"), "its files gone"); CHECK(holding("\"AA\"") == 0 && holding("KK") == 0 && holding("key-" A) == 0 && holding("aaaaa@example.com") == 0, "nothing of it left on the device"); CHECK(acct_count() == 2 && mine("CC"), "the one in use untouched");
  acct_use(B); CHECK(mine("BB"), "nor the other"); }
static void test_nowrite(void) { three(); failWrite = 1; CHECK(acct_use(A) == 0, "no room: refused"); CHECK(!strcmp(acct_active(), C) && mine("CC"), "C as it was"); CHECK(!acct_leave() && mine("CC"), "nor put away"); CHECK(!sign(B) && mine("CC"), "nor another signed in"); failWrite = 0; reboot(); CHECK(mine("CC"), "after a restart too"); CHECK(acct_use(A) == 1 && mine("AA"), "with room: done"); }
static void test_power(void) {
  for (int after = 0; after < 2; after++) for (int how = 0; how < 3; how++) { three(); if (how == 2) acct_use(B); store_flush(); store_writes_wait(); fflush(stdout); pid_t p = fork();
      if (!p) { if (after) dieAfter = 1; else dieBefore = 1; if (how == 0) acct_use(A); else if (how == 1) acct_leave(); else sign(C); _exit(0); }
      int st; waitpid(p, &st, 0); CHECK(WEXITSTATUS(st) == (after ? 8 : 7), "the power went there"); store_person_attach(NULL, NULL); store_init(dir); profiles_account_enter(acct_active());
      const char *was = how == 2 ? B : C, *wt = how == 2 ? "BB" : "CC", *to = how == 0 ? A : how == 1 ? "" : C, *tt = how == 0 ? "AA" : "CC";
      if (!after) CHECK(!strcmp(acct_active(), was) && mine(wt), "before it: still the one it was, whole"); else CHECK(!strcmp(acct_active(), to) && (how == 1 || mine(tt)), "after it: the new one, whole");
      CHECK(acct_use(B) == 1 && mine("BB") && acct_use(A) == 1 && mine("AA") && acct_use(C) == 1 && mine("CC"), "and every one can still be entered"); } }
static void test_expired(void) {
  three(); acct_use(A); one("lib", "A2"); store_remove("authKey"); store_flush(); CHECK(!*acct_active() && !acct_ready(A), "A's session over"); CHECK(acct_use(A) == -1, "it has to sign in");
  CHECK(only("lib", "A2"), "its things still here"); CHECK(acct_use(B) == 1 && mine("BB"), "B entered meanwhile"); CHECK(acct_use(A) == -1 && mine("BB"), "A still has to"); acct_leave(); CHECK(sign(A), "A signs in"); CHECK(only("lib", "A2") && only("addons", "AA"), "what it had last, back"); CHECK(acct_check_pin(A, "1111"), "the same PIN");
  store_remove("authKey"); CHECK(sign(A) && only("lib", "A2"), "signed in again in place"); store_remove("authKey"); CHECK(sign(B) && mine("BB"), "another signs in over an ended session: nothing mixed"); CHECK(acct_use(A) == -1, "the ended one put away"); }
static void test_forgot(void) { three(); acct_forgot(A); CHECK(acct_check_pin(A, "1111"), "asked for alone, it opens nothing"); acct_leave(); sign(B); CHECK(acct_check_pin(A, "1111") && acct_check_pin(B, "2222"), "signing in as another clears nothing"); acct_forgot(A); acct_leave(); sign(A); CHECK(acct_needs_pin() && mine("AA"), "signed in again: a new PIN to make, its things as they were"); }
static void test_limit(void) { fresh(); char id[20]; for (int i = 0; i < 5; i++) { snprintf(id, sizeof id, "acct%04d%d%d%d%d", i, i, i, i, i); sign(id); acct_remember(); acct_leave(); } CHECK(acct_count() == 5, "five"); sign("sixth0006666"); acct_remember(); CHECK(acct_count() == 5, "never six"); CHECK(!acct_leave() && !strcmp(acct_active(), "sixth0006666"), "a sixth is never dropped by surprise");
  CHECK(acct_use("../../etc") == -1 && acct_use("") == -1, "no such account"); }
static void test_remove_mine(void) { three(); acct_remove(C); CHECK(!*acct_active() && !store_node("lib") && acct_count() == 2, "the one in use removed: nobody signed in"); CHECK(!strcmp(store_get("subsLang", ""), "CC"), "the TV keeps its settings"); store_remove("subsLang"); store_flush(); CHECK(!store_node("cwHide") && holding("key-" C) == 0 && holding("\"CC\"") == 0 && !has("trakt-acct-" C ".auth"), "nothing of it left"); CHECK(acct_use(B) == 1 && mine("BB"), "another entered from there"); acct_remove(A); acct_remove(B); CHECK(acct_count() == 0 && !store_root_node("accounts"), "none left: as new"); sign(A); CHECK(!store_node("lib"), "A again: from nothing"); }
int main(void) {
  snprintf(dir, sizeof dir, "/tmp/sb-accounts-%d", (int)getpid()); acct_on_change(chg); acct_on_leave(lv); if (!freopen("/dev/null", "w", stderr)) {}
  test_single(); test_round(); test_profiles(); test_nowrite(); test_power(); test_expired(); test_forgot(); test_limit(); test_remove_mine();
  char c[700]; snprintf(c, sizeof c, "rm -rf %s", dir); if (system(c)) {} printf("%d checks, %d failed\n", checks, fails); return fails != 0; }
