#!/bin/bash
# Packs the app for Samsung TVs of 2017 as a .wgt (a zip, not signed: Apps2Samsung signs it for the TV it installs on)
set -euo pipefail
cd "$(dirname "$0")"
V=$(sed -n "s/^var VERSION = '\([0-9.]*\)'.*/\1/p" app/app.js)
grep -q " version=\"$V\"" app/config.xml || { echo "app.js and config.xml have different versions" >&2; exit 1; }
O="$PWD/stremio-claude-samsung-2017-$V.wgt"; rm -f "$O"; (cd app && zip -qX -9 "$O" config.xml index.html app.css app.js data.js faces.png inter-400.woff2 inter-500.woff2 inter-600.woff2 inter-700.woff2 INTER-LICENSE.txt icon.png logo.png service.js engine-licenses.txt); sha256sum "$O"
