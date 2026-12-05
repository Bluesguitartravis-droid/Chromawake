#!/bin/bash
# Run the offline CHROMAWAKE ISO build on Linux desktop (needs python3 + chrome/chromium). Gamepad works via browser Gamepad API.
D="$(cd "$(dirname "$0")/." && pwd)"
python3 -m http.server 8777 --bind 127.0.0.1 --directory "$D" >/dev/null 2>&1 & S=$!
trap "kill $S" EXIT; sleep 1
for B in google-chrome chromium chromium-browser; do command -v $B >/dev/null && exec_b=$B && break; done
$exec_b --app=http://127.0.0.1:8777/index.html --start-fullscreen --user-data-dir=/tmp/chromawake-iso-profile
