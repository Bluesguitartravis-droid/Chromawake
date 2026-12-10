# Cutting a CHROMAWAKE release (in-game updater)

The game checks `https://api.github.com/repos/Bluesguitartravis-droid/Chromawake/releases/latest` at launch (cached 6 h)
and from **Pause → CHECK FOR UPDATES**. A release is offered when:

* `tag_name` is `vX.Y.Z`, and
* the release **body contains a line `versionCode: N`** with N greater than the installed build's versionCode, and
* it has an `.apk` asset (the game downloads `chromawake.apk` through the Android bridge and opens the system installer).

## Steps

1. Bump `src/version.ts` (`VERSION`, `VERSION_CODE`) and `package.json` / `package-lock.json` `version` to match.
   `tools/build-apk.sh` reads the versionCode from `src/version.ts`.
2. Run the headless suite (`node tools/headless-test.mjs`, alone) and commit.
3. Build with the **same signing keystore as every previous release** (otherwise Android refuses to install the update
   over the old build). The keystore lives outside the repo (default: the SDK's `debug.keystore`; override with
   `KEYSTORE`, `KEYSTORE_PASS`, `KEY_PASS`, `KEY_ALIAS` env vars). Never commit it; `.gitignore` blocks `*.keystore`, `*.jks`, etc.
4. Write release notes to a file (short changelog; the game shows them in the update prompt).
5. `GITHUB_CHROMAWAKE_CLASSIC_TOKEN=… NOTES_FILE=release-notes/vX.Y.Z.md tools/release.sh` (a classic PAT with `public_repo`; the fine-grained token creates releases but 500s on asset uploads)
   * builds + verifies the APK (aapt2 version check, apksigner verify),
   * pushes `master` and the `vX.Y.Z` tag with a one-shot auth header (the token is never written to `.git/config`),
   * creates the release with body = notes + `versionCode: N`,
   * uploads `release/chromawake.apk` as the asset,
   * prints what an unauthenticated `releases/latest` returns (what players' games will see).

## Manual alternative

1. `git tag vX.Y.Z && git push origin master vX.Y.Z`
2. GitHub → Releases → Draft new release from the tag; paste notes and add the line `versionCode: N`.
3. Attach `release/chromawake.apk` and publish (not as a pre-release; the API's `latest` skips drafts / pre-releases).
