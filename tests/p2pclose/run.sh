#!/bin/bash
# tests/p2pclose/run.sh : what a torrent gave is noted when the player closes (src/core/p2p.c with a stand-in engine)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; mkdir -p "$ROOT/build"
# (the rest of the app is not linked: nothing of it is called on the way tested)
${CC:-cc} -std=gnu11 -D_GNU_SOURCE -w -O1 -g -no-pie -ffunction-sections -fdata-sections $(sdl2-config --cflags 2>/dev/null || echo -I"${SDL_INC:-/usr/include}") -I"$ROOT/src" -I"$ROOT/third_party/cjson" \
  "$ROOT/tests/p2pclose/test.c" "$ROOT/src/core/p2pseen.c" "$ROOT/third_party/cjson/cJSON.c" -Wl,--gc-sections -Wl,--unresolved-symbols=ignore-all -lm -lpthread -ldl -o "$ROOT/build/p2pclose_test"
"$ROOT/build/p2pclose_test" 2>/dev/null
