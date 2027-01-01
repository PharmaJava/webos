/* tests/p2pclose: what a torrent gave here is noted when the player closes, while the engine still knows it (1.7.7 asked after
   it had let it go: one that never started was not marked in the list). p2p.c with an engine of its own here */
#include "../../src/core/p2p.c"

static char seen[4096], top[32]; static int gone, err; static Uint32 ms; static int bad;
Uint32 SDL_GetTicks(void) { return ms; }
const char *store_get(const char *k, const char *d) { return !strcmp(k, "p2pSeen") ? seen : !strcmp(k, "p2pMbps") && top[0] ? top : d; }
void store_set(const char *k, const char *v) { if (!strcmp(k, "p2pSeen")) snprintf(seen, sizeof seen, "%s", v ? v : ""); if (!strcmp(k, "p2pMbps")) snprintf(top, sizeof top, "%s", v ? v : ""); }
static int t_files(const char *ih, sbe_file *f, int n) { (void)ih; (void)f; (void)n; return gone || err ? -2 : 1; }
static void t_remove_all(void) { gone = 1; }
static sbe_api T_E;

#define H "0123456789abcdef0123456789abcdef01234567"
static void film(double secs, int played, double peak, double slowS) {
  seen[0] = top[0] = 0; gone = err = 0; memset(&A, 0, sizeof A); memset(&L, 0, sizeof L); memset(&R, 0, sizeof R);
  ms = 1000000; snprintf(A.ih, sizeof A.ih, "%s", H); A.startT0 = now_s() - secs; A.playedOnce = played; A.size = 6000000000ull; A.dur = 6600; L.peak = peak; L.slowS = (int)slowS; L.slow = slowS > 0; }
static void check(const char *what, int kept, int wantSlow) {
  double v = 0; int slow = 0, is = p2p_seen("p2p://" H "/0", &v, &slow), ok = is == kept && (!kept || slow == wantSlow);
  printf("%s  %s (kept %d, slow %d, %.1f Mbps)\n", ok ? "ok  " : "FAIL", what, is, slow, v); bad += !ok; }

int main(void) {
  T_E.files = t_files; T_E.remove_all = t_remove_all; E = &T_E; ENG_SET(ENG_ON);
  film(40, 0, 0, 0); p2p_player_closed(); check("never started, then Back: marked", 1, 1);
  printf("%s  and the engine lets it go\n", gone && !A.ih[0] ? "ok  " : "FAIL"); bad += !(gone && !A.ih[0]);
  film(600, 1, 3e6, 0); p2p_player_closed(); check("played well: kept as fine", 1, 0);
  film(600, 1, 3e6, 60); p2p_player_closed(); check("the film waited for it: kept as slow", 1, 1);
  film(5, 0, 0, 0); p2p_player_closed(); check("left at once: no verdict", 0, 0);
  film(40, 0, 0, 0); err = 1; p2p_player_closed(); check("the engine's own error: not the torrent's fault", 0, 0);
  printf(bad ? "%d failed\n" : "all ok\n", bad); return bad != 0; }
