#!/bin/bash
# Run CHROMAWAKE 3D on Linux desktop (python3 + chrome/chromium). Builds dist/bundle.js first if missing. Gamepad works via the browser Gamepad API.
cd "$(dirname "$0")"
[ -f dist/bundle.js ] || npm run build
PORT=${PORT:-8777}
python3 -m http.server $PORT --bind 127.0.0.1 >/dev/null 2>&1 & S=$!
trap "kill $S" EXIT; sleep 1
for B in google-chrome chromium chromium-browser; do command -v $B >/dev/null && CH=$B && break; done
$CH --app=http://127.0.0.1:$PORT/index.html --start-fullscreen --user-data-dir=/tmp/chromawake-3d-profile
