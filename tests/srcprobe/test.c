/* srcprobe.c against real files made with ffmpeg, its net answered from disk: what it tells, and how little it reads */
#include "core/srcprobe.h"
#include "core/net.h"
#include "core/best.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static long bytes; static int reqs, fail, total; static const long long PAD = 80LL << 20; /* (the file said to be a film's size) */
struct NetRange { int x; };
NetRange *net_range_new(void) { return calloc(1, sizeof(NetRange)); } void net_range_free(NetRange *r) { free(r); }
static int norange, small;
int net_range_get(NetRange *r, const char *url, long long at, long len, unsigned char **out, long *got, long long *tot, int *st, int ms) { (void)r; (void)ms; reqs++; *st = 206; if (norange) { *st = 200; return NR_NORANGE; }
  FILE *f = fopen(url, "rb"); if (!f) return NR_HTTP; fseek(f, 0, SEEK_END); long z = ftell(f); *tot = small || z > PAD ? z : PAD; /* (what follows the real bytes: zeros) */
  if (len > *tot - at) len = (long)(*tot - at); if (len <= 0) { fclose(f); return NR_HTTP; } unsigned char *b = calloc(1, (size_t)len); if (at < z) { fseek(f, at, SEEK_SET); if (fread(b, 1, (size_t)len, f)) {} } fclose(f); *out = b; *got = len; bytes += len; return NR_OK; }
unsigned net_file(const char *p, NetCb cb, void *ud) { (void)p; (void)cb; (void)ud; return 0; } void plat_thread_background(int n) { (void)n; }
const char *T(const char *s) { return s; } const char *T1(const char *s, const char *k, const char *v) { (void)k; (void)v; return s; } const TvCaps *best_caps(void) { return NULL; } double best_net_mbps(void) { return 100; }
static void want(const char *file, const char *langs, int res) { SrcFacts f; bytes = 0; reqs = 0; total++; int ok = src_read(file, &f), r = best_res_class(f.w, f.h);
  int good = !strcmp(f.langs, langs) && r == res && bytes <= 400 * 1024; if (!good) fail++; printf("%s %s: \"%s\" %d (%dx%d), %d reads %ld KB%s\n", good ? "ok  " : "FAIL", strrchr(file, '/') + 1, f.langs, r, f.w, f.h, reqs, bytes / 1024, ok ? "" : " (not read)"); }
int main(int argc, char **argv) { (void)argc; char p[600];
#define W(n, l, r) snprintf(p, sizeof p, "%s/%s", argv[1], n); want(p, l, r)
  W("two.mkv", "rus+eng", 1080); W("front.mp4", "spa+eng", 720); W("back.mp4", "spa+eng", 720); W("und.mkv", "", 2160); W("live.mkv", "kor", 1080); W("comment.mkv", "ita", 1080); W("subs.mkv", "jpn", 480); W("noise.bin", "", 0); W("cut.mkv", "", 0);
  small = 1; W("two.mkv", "", 0); small = 0; norange = 1; W("two.mkv", "", 0); norange = 0;
  /* noise over a real head: never a crash, never a read without end */
  snprintf(p, sizeof p, "%s/two.mkv", argv[1]); for (int k = 0; k < 2; k++) { snprintf(p, sizeof p, "%s/%s", argv[1], k ? "front.mp4" : "two.mkv"); FILE *f = fopen(p, "rb"); fseek(f, 0, SEEK_END); long z = ftell(f); if (z > 200000) z = 200000; rewind(f); unsigned char *b = malloc((size_t)z), *c = malloc((size_t)z); if (fread(b, 1, (size_t)z, f)) {} fclose(f); srand(7);
    for (int i = 0; i < 1500; i++) { memcpy(c, b, (size_t)z); for (int q = 0; q < 1 + i % 12; q++) c[rand() % (i & 1 ? 600 : 6000)] = (unsigned char)rand(); char o[620]; snprintf(o, sizeof o, "%s/fuzz", argv[1]); f = fopen(o, "wb"); fwrite(c, 1, 8000 < z ? 8000 : (size_t)z, f); fclose(f); SrcFacts x; reqs = 0; src_read(o, &x); if (reqs > 14) { fail++; printf("FAIL %d reads\n", reqs); break; } } free(b); free(c); }
  printf("srcprobe: %d files, %d failed\n", total, fail); return fail != 0; }
