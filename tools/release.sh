#!/bin/bash
# Cut a GitHub Release for the in-game updater: tag vX.Y.Z, build + verify the APK, create the release with a
# `versionCode: N` body line, upload release/chromawake.apk as the asset. See tools/release.md.
# Needs: GITHUB_CHROMAWAKE_TOKEN (fine-grained, Contents read/write on the repo) in the environment. Never echo it.
set -euo pipefail
cd "$(dirname "$0")/.."
REPO=${REPO:-Bluesguitartravis-droid/Chromawake}
VERSION=$(sed -n "s/.*VERSION = '\([0-9.]*\)'.*/\1/p" src/version.ts)
VC=$(sed -n 's/.*VERSION_CODE = \([0-9]*\).*/\1/p' src/version.ts)
TAG="v$VERSION"
NOTES_FILE=${NOTES_FILE:-}
: "${GITHUB_CHROMAWAKE_TOKEN:?set GITHUB_CHROMAWAKE_TOKEN}"
[ "$(node -p "require('./package.json').version")" = "$VERSION" ] || { echo "package.json version != src/version.ts" >&2; exit 1; }
git diff --quiet && git diff --cached --quiet || { echo "commit your changes first" >&2; exit 1; }

if [ "${SKIP_BUILD:-0}" != 1 ]; then npm run apk; fi
BT=${BT:-${ANDROID_SDK:-/workspace/tools/android-sdk}/build-tools/34.0.0}
export PATH=/workspace/tools/jdk/bin:$PATH
"$BT/aapt2" dump badging release/chromawake.apk | grep -q "versionCode='$VC' versionName='$VERSION'" || { echo "APK version mismatch" >&2; exit 1; }
"$BT/apksigner" verify release/chromawake.apk

AUTH="Authorization: Bearer $GITHUB_CHROMAWAKE_TOKEN"
git -c http.extraHeader="Authorization: Basic $(printf 'x-access-token:%s' "$GITHUB_CHROMAWAKE_TOKEN" | base64 -w0)" push "https://github.com/$REPO.git" master
git tag -f "$TAG"
git -c http.extraHeader="Authorization: Basic $(printf 'x-access-token:%s' "$GITHUB_CHROMAWAKE_TOKEN" | base64 -w0)" push "https://github.com/$REPO.git" "refs/tags/$TAG"

BODY=$( { if [ -n "$NOTES_FILE" ]; then cat "$NOTES_FILE"; else echo "CHROMAWAKE $TAG"; fi; echo; echo "versionCode: $VC"; } )
PAYLOAD=$(node -e 'const [tag, body] = process.argv.slice(1); process.stdout.write(JSON.stringify({ tag_name: tag, name: tag, body, draft: false, prerelease: false, make_latest: "true" }))' "$TAG" "$BODY")
REL=$(curl -sS -X POST -H "$AUTH" -H "Accept: application/vnd.github+json" "https://api.github.com/repos/$REPO/releases" -d "$PAYLOAD")
ID=$(node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).id || ""' <<<"$REL")
[ -n "$ID" ] || { echo "release create failed: $(node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).message' <<<"$REL")" >&2; exit 1; }
curl -sS -X POST -H "$AUTH" -H "Content-Type: application/vnd.android.package-archive" --data-binary @release/chromawake.apk \
  "https://uploads.github.com/repos/$REPO/releases/$ID/assets?name=chromawake.apk" | node -p 'const j = JSON.parse(require("fs").readFileSync(0, "utf8")); j.browser_download_url || ("upload failed: " + j.message)'
# What the game sees (no auth):
curl -sS "https://api.github.com/repos/$REPO/releases/latest" | node -p 'const j = JSON.parse(require("fs").readFileSync(0, "utf8")); `${j.tag_name} ${(j.assets || []).map((a) => a.name).join(",")} ${j.html_url}`'
