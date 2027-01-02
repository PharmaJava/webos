/* (Stremio Claude) what a direct link's file really is, before it is opened: the languages of its sound and the size of its
   picture, from its own first bytes (a Matroska file's Tracks, an MP4's moov), a few ranged reads of 64 KB. Never a torrent,
   never a file a debrid service would have to fetch first (best_probe_ok says which) */
#ifndef SB_SRCPROBE_H
#define SB_SRCPROBE_H
#include "core/stremio.h"
typedef struct { char langs[80]; int w, h; long long size; } SrcFacts;   /* langs "eng+spa" in best.c's codes, "" when any track doesn't say its own */
int  src_read(const char *url, SrcFacts *f);                       /* blocking: 1 when its tracks were read */
/* one at a time, off the drawing thread; cb on the main thread with what the file tells ("eng+r1080", as best_audio_learn
   keeps it), "" nothing. 0: one is still being read */
int  src_probe(const Stream *s, void (*cb)(const Stream *s, const char *facts, void *ud), void *ud);
#endif
