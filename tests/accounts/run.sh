#!/bin/bash
# tests/accounts/run.sh : several Stremio accounts on one device (src/core/accounts.c, over the real store and profiles)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; mkdir -p "$ROOT/build"
cc -std=c11 -D_GNU_SOURCE -Wall -Wextra -Wno-unused-parameter -Wno-misleading-indentation -Wno-format-truncation -Wno-deprecated-declarations -O1 -g ${SB_ASAN:+-fsanitize=address,undefined} -Wl,--wrap=store_commit -Wl,--wrap=store_write_json_sync \
  -I"$ROOT/tests/profiles/stub" -I"$ROOT/tests/sbx/stub" -I"$ROOT/src" -I"$ROOT/third_party/cjson" -I"$ROOT/third_party/crypto" \
  "$ROOT/tests/accounts/test_accounts.c" "$ROOT/src/core/accounts.c" "$ROOT/src/core/store.c" "$ROOT/src/core/profiles.c" "$ROOT/third_party/cjson/cJSON.c" "$ROOT/src/core/sbrand.c" "$ROOT/third_party/crypto/sbcrypto.c" "$ROOT/third_party/crypto/aes.c" "$ROOT/third_party/crypto/sha256.c" -lz -lm -lpthread -o "$ROOT/build/accounts_test"
"$ROOT/build/accounts_test"
