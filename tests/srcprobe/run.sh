#!/bin/bash
# tests/srcprobe/run.sh : what a direct link's first bytes tell (needs ffmpeg, for its files)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; D="$(mktemp -d)"; trap 'rm -rf "$D"' EXIT; mkdir -p "$ROOT/build"
v() { echo "-f lavfi -i color=s=$1:d=2:r=5"; }; A="-f lavfi -i sine=d=2"; X="-c:v libx264 -preset ultrafast -c:a aac"; F="ffmpeg -v error -y"
$F $(v 1920x800) $A $A -map 0 -map 1 -map 2 $X -metadata:s:a:0 language=rus -metadata:s:a:1 language=eng "$D/two.mkv"
$F $(v 1280x720) $A $A -map 0 -map 1 -map 2 $X -metadata:s:a:0 language=spa -metadata:s:a:1 language=eng -movflags +faststart "$D/front.mp4"
$F -f lavfi -i testsrc2=s=1280x720:d=6:r=25 $A $A -map 0 -map 1 -map 2 $X -metadata:s:a:0 language=spa -metadata:s:a:1 language=eng "$D/back.mp4"
$F $(v 3840x1600) $A $A -map 0 -map 1 -map 2 $X -metadata:s:a:0 language=rus -metadata:s:a:1 language=und "$D/und.mkv"
$F $(v 1440x1080) $A $X -metadata:s:a:0 language=kor -live 1 "$D/live.mkv"
$F $(v 1920x1080) $A $A -map 0 -map 1 -map 2 $X -metadata:s:a:0 language=ita -metadata:s:a:1 language=eng -metadata:s:a:1 title="Director's commentary" "$D/comment.mkv"
printf '1\n00:00:00,000 --> 00:00:01,000\nhola\n' > "$D/s.srt"; $F $(v 720x576) $A -i "$D/s.srt" $X -c:s srt -metadata:s:a:0 language=jpn -metadata:s:s:0 language=spa "$D/subs.mkv"
head -c 300000 /dev/urandom > "$D/noise.bin"; head -c 300 "$D/two.mkv" > "$D/cut.mkv"
${CC:-cc} -std=c11 -D_GNU_SOURCE -DSB_BEST_PURE -Wall -Wextra -Wno-unused-parameter -Wno-unused-const-variable -O1 -g ${SB_ASAN:+-fsanitize=address,undefined} -I"$ROOT/src" -I"$ROOT/third_party/cjson" \
  "$ROOT/tests/srcprobe/test.c" "$ROOT/src/core/srcprobe.c" "$ROOT/src/core/best.c" "$ROOT/third_party/cjson/cJSON.c" -lm -lpthread -o "$ROOT/build/srcprobe_test"
"$ROOT/build/srcprobe_test" "$D"
