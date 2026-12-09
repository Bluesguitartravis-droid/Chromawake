#!/bin/bash
# Rebuild the offline Android APK -> release/chromawake.apk (signed with the debug keystore).
set -euo pipefail
cd "$(dirname "$0")/.."
SDK=${ANDROID_SDK:-/workspace/tools/android-sdk}
BT=$SDK/build-tools/34.0.0; AJ=$SDK/platforms/android-34/android.jar
KS=${KEYSTORE:-$SDK/debug.keystore}
export PATH=/workspace/tools/jdk/bin:$PATH
npm run build --silent
S=apk-stage; rm -rf $S; mkdir -p $S/assets/www $S/gen $S/cls release
cp -r index.html assets shim dist $S/assets/www/
$BT/aapt2 compile --dir android/res -o $S/res.zip
$BT/aapt2 link -o $S/base.apk -I $AJ --manifest android/AndroidManifest.xml -R $S/res.zip -A $S/assets/ --java $S/gen \
  -0 wav -0 ogg -0 glb -0 png -0 wasm --min-sdk-version 26 --target-sdk-version 34 --version-code ${VERSION_CODE:-11} --version-name "$(node -p "require('./package.json').version")"
javac -source 8 -target 8 -classpath $AJ -d $S/cls $(find android/src $S/gen -name '*.java') 2> $S/javac.log || { cat $S/javac.log; echo "javac failed" >&2; exit 1; }
$BT/d8 --release --lib $AJ --output $S $S/cls/com/chromawake/iso/*.class
cp $S/base.apk $S/unsigned.apk; (cd $S && $BT/aapt add unsigned.apk classes.dex >/dev/null)
$BT/zipalign -f -p 4 $S/unsigned.apk $S/aligned.apk
$BT/apksigner sign --ks $KS --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey --out release/chromawake.apk $S/aligned.apk
rm -f release/chromawake.apk.idsig
ls -la release/chromawake.apk
