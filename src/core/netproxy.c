/* (Stremio Claude) the person's own proxy (core/netproxy.h) */
#include "core/netproxy.h"
#include "core/net.h"
#include "core/store.h"
#include "core/httpd.h"
#include <pthread.h>
#include <stdio.h>
#include <string.h>
#include <ctype.h>

static pthread_mutex_t mu = PTHREAD_MUTEX_INITIALIZER;
static char sent[200]; static int hasSent; static unsigned gen;
static int mode_n(const char *m) { return !strcmp(m, "always") ? 2 : !strcmp(m, "off") ? 0 : 1; }
static void apply(void) { net_proxy_set(store_root_get("netProxy", ""), mode_n(netproxy_mode())); }
const char *netproxy_addr(void) { return store_root_get("netProxy", ""); }
const char *netproxy_mode(void) { return store_root_get("netProxyMode", "auto"); }
void netproxy_set_mode(const char *m) { store_root_set("netProxyMode", m); apply(); }
void netproxy_clear(void) { store_root_set("netProxy", ""); apply(); fprintf(stderr, "[net] the proxy removed\n"); }
unsigned netproxy_generation(void) { return gen; }
/* the phone page's Save, on the server's thread: tidied ("host:port", or with http:// socks5:// socks5h://), tried, then
   handed to the main thread to keep */
static int on_sent(const char *in) {
  char a[200]; size_t n = 0; for (const char *p = in; *p && n + 1 < sizeof a; p++) if (!isspace((unsigned char)*p)) a[n++] = *p; a[n] = 0;
  if (!n || !strchr(a, ':')) return 0;
  if (strstr(a, "://") && strncmp(a, "http://", 7) && strncmp(a, "socks5://", 9) && strncmp(a, "socks5h://", 10) && strncmp(a, "socks4://", 9)) return 0;
  if (!net_proxy_check(a)) return 0;
  pthread_mutex_lock(&mu); snprintf(sent, sizeof sent, "%s", a); hasSent = 1; pthread_mutex_unlock(&mu); return 1; }
int netproxy_take(void) {
  char a[200]; int got = 0; pthread_mutex_lock(&mu); if (hasSent) { snprintf(a, sizeof a, "%s", sent); hasSent = 0; got = 1; } pthread_mutex_unlock(&mu);
  if (!got) return 0; store_root_set("netProxy", a); apply(); gen++; fprintf(stderr, "[net] a proxy kept\n"); return 1; }
void netproxy_load(void) { apply(); httpd_set_proxy_handler(on_sent); }
