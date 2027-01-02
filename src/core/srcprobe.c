/* (Stremio Claude) see srcprobe.h */
#include "core/srcprobe.h"
#include "core/best.h"
#include "core/net.h"
#include "platform/plat.h"
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <time.h>

#define WIN (64 * 1024)
#define MAX_PART (1024 * 1024)      /* a Tracks element read whole: never more */
#define READS 14
#define TIMEOUT_MS 7000
#define BUDGET_S 14.0
#define LEAST (60LL * 1024 * 1024)  /* smaller is no film: a debrid addon's "not ready yet" clip, a sample */

typedef struct { const char *url; NetRange *net; long long total, at; unsigned char *buf; long n; int reads; double until; SrcFacts *f; int ntr, mute, bad, comm; char clang[8]; } Rd;
static double mono(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec + t.tv_nsec / 1e9; }
/* bytes [at, at+len): from the window when it holds them, else one read */
static const unsigned char *get(Rd *j, long long at, long len) {
  if (len <= 0 || at < 0 || len > MAX_PART || (j->total > 0 && at + len > j->total)) return NULL;
  if (j->buf && at >= j->at && at + len <= j->at + j->n) return j->buf + (at - j->at);
  long want = len > WIN ? len : WIN; if (j->total > 0 && at + want > j->total) want = (long)(j->total - at);
  unsigned char *acc = malloc((size_t)want); long have = 0; if (!acc) return NULL;
  while (have < len && j->reads < READS && mono() < j->until) { unsigned char *b = NULL; long g = 0; long long t = -1; int st = 0; j->reads++;
    int e = net_range_get(j->net, j->url, at + have, want - have, &b, &g, &t, &st, TIMEOUT_MS); if (t > 0) j->total = t;
    if (g > want - have) g = want - have;
    if (b && g > 0) { memcpy(acc + have, b, (size_t)g); have += g; } free(b); if (e != NR_OK || g <= 0) break; }
  if (have < len) { free(acc); return NULL; }
  free(j->buf); j->buf = acc; j->at = at; j->n = have; return acc; }

/* a sound track's language into the list. A commentary doesn't count; one that says none leaves the file's languages unsaid */
static void sound(Rd *j, const char *tag, const char *name) {
  char l[64]; size_t k = 0; for (; name && name[k] && k + 1 < sizeof l; k++) l[k] = (char)(name[k] >= 'A' && name[k] <= 'Z' ? name[k] + 32 : name[k]); l[k] = 0;
  if (strstr(l, "comment") || strstr(l, "descripti") || strstr(l, "comentari")) return;
  const char *c = best_lang_tag(tag); if (!c) { j->mute = 1; return; }
  size_t o = strlen(j->f->langs); if (strstr(j->f->langs, c) || o + 5 >= sizeof j->f->langs) return; snprintf(j->f->langs + o, sizeof j->f->langs - o, "%s%s", o ? "+" : "", c); }

/* ---- Matroska ---- */
/* an element's head at o: its id, where its body starts, its size (-1 not said); 0 when it isn't there */
static int el(const unsigned char *b, long n, long o, unsigned *id, long *body, long long *size) {
  if (o >= n || !b[o]) return 0; int il = 1; while (il <= 4 && !(b[o] & (0x80 >> (il - 1)))) il++; if (il > 4 || o + il >= n) return 0;
  *id = 0; for (int i = 0; i < il; i++) *id = *id << 8 | b[o + i]; o += il;
  if (!b[o]) return 0; int sl = 1; while (!(b[o] & (0x80 >> (sl - 1)))) sl++; if (o + sl > n) return 0;
  long long v = b[o] & ((0x80 >> (sl - 1)) - 1); int ones = v == (0x80 >> (sl - 1)) - 1; for (int i = 1; i < sl; i++) { v = v << 8 | b[o + i]; if (b[o + i] != 0xff) ones = 0; }
  *size = ones ? -1 : v; *body = o + sl; return 1; }
static unsigned long long num(const unsigned char *b, long long n) { unsigned long long v = 0; for (long long i = 0; i < n && i < 8; i++) v = v << 8 | b[i]; return v; }
static void str(const unsigned char *b, long long n, char *o, size_t cap) { size_t k = n < (long long)cap - 1 ? (size_t)n : cap - 1; memcpy(o, b, k); o[k] = 0; }
static void mkv_track(Rd *j, const unsigned char *b, long n) {
  int type = 0, comm = 0, w = 0, h = 0; char lang[24] = "eng", bcp[24] = "", name[64] = ""; /* (a track that says no language is English: Matroska's own rule) */
  for (long o = 0; o < n;) { unsigned id; long d; long long z; if (!el(b, n, o, &id, &d, &z) || z < 0 || d + z > n) break;
    if (id == 0x83) type = (int)num(b + d, z); else if (id == 0x22B59C) str(b + d, z, lang, sizeof lang); else if (id == 0x22B59D) str(b + d, z, bcp, sizeof bcp); else if (id == 0x536E) str(b + d, z, name, sizeof name); else if (id == 0x55AF) comm = num(b + d, z) != 0;
    else if (id == 0xE0) for (long p = d; p < d + z;) { unsigned i2; long d2; long long z2; if (!el(b, (long)(d + z), p, &i2, &d2, &z2) || z2 < 0 || d2 + z2 > d + z) break; if (i2 == 0xB0) w = (int)num(b + d2, z2); else if (i2 == 0xBA) h = (int)num(b + d2, z2); p = (long)(d2 + z2); }
    o = (long)(d + z); }
  if (type == 1 && !j->f->w) { j->f->w = w; j->f->h = h; }
  if (type == 2 && !comm) { j->ntr++; sound(j, bcp[0] ? bcp : lang, name); } }
static int mkv_tracks_at(Rd *j, long long at, long long size) { if (size <= 0 || size > MAX_PART) return 0; const unsigned char *b = get(j, at, (long)size); if (!b) return 0;
  for (long o = 0; o < size;) { unsigned id; long d; long long z; if (!el(b, (long)size, o, &id, &d, &z) || z < 0 || d + z > size) break; if (id == 0xAE) mkv_track(j, b + d, (long)z); o = (long)(d + z); }
  return 1; }
static int head(Rd *j, long long at, unsigned *id, long long *body, long long *size) { long n = 12; if (j->total > 0 && at + n > j->total) n = (long)(j->total - at); const unsigned char *b = get(j, at, n); long d; if (!b || !el(b, n, 0, id, &d, size)) return 0; *body = at + d; return 1; }
static int read_mkv(Rd *j) {
  unsigned id; long long d, z, tracks = -1; if (!head(j, 0, &id, &d, &z) || id != 0x1A45DFA3 || z < 0) return 0;
  if (!head(j, d + z, &id, &d, &z) || id != 0x18538067) return 0; long long seg = d;
  for (long long at = seg; ;) { if (!head(j, at, &id, &d, &z)) break;
    if (id == 0x1654AE6B) return mkv_tracks_at(j, d, z);
    if (id == 0x114D9B74 && z > 0 && z < 4096) { const unsigned char *b = get(j, d, (long)z); /* the places of its parts: Tracks may be written after the film */
      if (b) for (long o = 0; o < z;) { unsigned i1; long d1; long long z1; if (!el(b, (long)z, o, &i1, &d1, &z1) || z1 < 0 || d1 + z1 > z) break; unsigned long long what = 0, pos = 0;
        if (i1 == 0x4DBB) for (long p = d1; p < d1 + z1;) { unsigned i2; long d2; long long z2; if (!el(b, (long)(d1 + z1), p, &i2, &d2, &z2) || z2 < 0 || d2 + z2 > d1 + z1) break; if (i2 == 0x53AB) what = num(b + d2, z2); else if (i2 == 0x53AC) pos = num(b + d2, z2); p = (long)(d2 + z2); }
        if (what == 0x1654AE6B && pos < (1ull << 50)) tracks = seg + (long long)pos; o = (long)(d1 + z1); } }
    if (id == 0x1F43B675 || z < 0) break; at = d + z; }
  return tracks >= 0 && head(j, tracks, &id, &d, &z) && id == 0x1654AE6B ? mkv_tracks_at(j, d, z) : 0; }

/* ---- MP4 ---- */
static unsigned be32(const unsigned char *p) { return (unsigned)p[0] << 24 | (unsigned)p[1] << 16 | (unsigned)p[2] << 8 | p[3]; }
static int box(Rd *j, long long at, long long end, char t[4], long long *body, long long *bend) {
  if (at + 8 > end) return 0; const unsigned char *h = get(j, at, end - at >= 16 ? 16 : 8); if (!h) return 0; long long z = be32(h), hl = 8; memcpy(t, h + 4, 4);
  if (z == 1) { if (end - at < 16) return 0; z = (long long)((unsigned long long)be32(h + 8) << 32 | be32(h + 12)); hl = 16; } else if (!z) z = end - at;
  if (z < hl || z > end - at) return 0; *body = at + hl; *bend = at + z; return 1; }
static int child(Rd *j, long long a, long long e, const char *want, long long *b, long long *be) { for (char t[4]; a < e && box(j, a, e, t, b, be); a = *be) if (!memcmp(t, want, 4)) return 1; return 0; }
static int read_mp4(Rd *j) {
  long long end = j->total, a = 0, mb = 0, me = 0, b, e; char t[4]; int ok = 0;
  for (int k = 0; k < 12 && a < end && box(j, a, end, t, &b, &e); k++, a = e) if (!memcmp(t, "moov", 4)) { mb = b; me = e; ok = 1; break; }
  if (!ok) return 0;
  for (a = mb; a < me && box(j, a, me, t, &b, &e); a = e) { if (memcmp(t, "trak", 4)) continue; long long db, de, hb, he, kb, ke; int w = 0, h = 0;
    if (child(j, b, e, "tkhd", &kb, &ke) && ke - kb >= 84) { const unsigned char *p = get(j, ke - 8, 8); if (p) { w = (int)(be32(p) >> 16); h = (int)(be32(p + 4) >> 16); } }
    if (!child(j, b, e, "mdia", &db, &de) || !child(j, db, de, "hdlr", &hb, &he) || he - hb < 12) { j->bad = 1; continue; }
    const unsigned char *p = get(j, hb + 8, 4); if (!p) { j->bad = 1; break; } char kind[4]; memcpy(kind, p, 4);
    if (!memcmp(kind, "vide", 4) && !j->f->w) { j->f->w = w; j->f->h = h; }
    if (!memcmp(kind, "soun", 4)) { char lang[4] = ""; j->ntr++; if (child(j, db, de, "mdhd", &hb, &he) && he - hb >= 22) { p = get(j, hb, 1); int v1 = p && p[0] == 1; if (v1 && he - hb < 34) { j->mute = 1; continue; } p = get(j, hb + (v1 ? 32 : 20), 2);
        if (p) { unsigned v = (unsigned)p[0] << 8 | p[1]; if (v >= 0x400 && v < 0x8000) for (int i = 0; i < 3; i++) lang[i] = (char)(0x60 + (v >> (10 - 5 * i) & 31)); } }
      sound(j, lang, ""); } }
  if (a < me) j->bad = 1; /* (not all its tracks were read: the languages may be incomplete) */
  return j->ntr > 0 || j->f->w > 0; }

int src_read(const char *url, SrcFacts *f) {
  memset(f, 0, sizeof *f); Rd j; memset(&j, 0, sizeof j); j.url = url; j.f = f; j.total = -1; j.until = mono() + BUDGET_S; j.net = net_range_new(); if (!j.net) return 0; int ok = 0;
  const unsigned char *b = get(&j, 0, 16);
  if (b && j.total >= LEAST) ok = be32(b) == 0x1A45DFA3 ? read_mkv(&j) : !memcmp(b + 4, "ftyp", 4) ? read_mp4(&j) : 0;
  f->size = j.total; if (!ok || j.mute || j.bad || !j.ntr) f->langs[0] = 0; if (!ok) f->w = f->h = 0;
  free(j.buf); net_range_free(j.net); return ok; }

typedef struct { Stream s; void (*cb)(const Stream *, const char *, void *); void *ud; SrcFacts f; int ok; double t; } Job;
static int busy; /* (main thread) */
static void on_done(int st, const unsigned char *b, size_t n, void *ud) { (void)st; (void)b; (void)n; Job *j = ud; char o[120] = ""; busy = 0;
  int r = j->ok ? best_res_class(j->f.w, j->f.h) : 0; if (r || j->f.langs[0]) { snprintf(o, sizeof o, "%s", j->f.langs); if (r) { size_t k = strlen(o); snprintf(o + k, sizeof o - k, "%sr%d", k ? "+" : "", r); } }
  fprintf(stderr, "[probe] a direct link looked into in %.1f s: %s (%dx%d)\n", j->t, o[0] ? o : "nothing told", j->f.w, j->f.h); /* (never its address) */
  j->cb(&j->s, o, j->ud); free(j); }
static void *run(void *a) { Job *j = a; plat_thread_background(5); double t = mono(); j->ok = src_read(j->s.url, &j->f); j->t = mono() - t; net_file("", on_done, j); return NULL; }
int src_probe(const Stream *s, void (*cb)(const Stream *, const char *, void *), void *ud) {
  if (busy) return 0; Job *j = calloc(1, sizeof *j); if (!j) return 0; j->s = *s; j->cb = cb; j->ud = ud; busy = 1;
  pthread_t t; if (pthread_create(&t, NULL, run, j)) { busy = 0; free(j); return 0; } pthread_detach(t); return 1; }
