#!/bin/bash
# Wraps dist/ in an Android app: `npm run build`, then android/build.sh -> build/PulseRunner.apk (signed).
# Needs JAVA_HOME (JDK 17), BUILD_TOOLS (Android build-tools folder) and PLATFORM (folder with android.jar), not Android Studio.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$JAVA_HOME/bin:$BUILD_TOOLS:$PATH"
work=build/android; key=android/release.keystore; pass=android/release.pass
rm -rf "$work"; mkdir -p "$work"/{res/drawable-nodpi,res/mipmap-xxxhdpi,classes,assets}

# Updates install over the old app, and keep its save, only when signed with this same key: back both files up
if [ ! -f "$key" ]; then
  (umask 077; openssl rand -hex 16 > "$pass")
  keytool -genkeypair -keystore "$key" -storetype PKCS12 -storepass:file "$pass" -alias game -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Pulse Runner"
  chmod 600 "$key"
fi

cp -R android/res/. "$work/res/"
sips -z 432 432 public/images/app-icon.png --out "$work/res/drawable-nodpi/art.png" >/dev/null
sips -z 192 192 public/images/app-icon.png --out "$work/res/mipmap-xxxhdpi/icon.png" >/dev/null
rsync -a --exclude='*.map' dist/ "$work/assets/www/"

aapt2 compile --dir "$work/res" -o "$work/res.zip"
aapt2 link "$work/res.zip" -I "$PLATFORM/android.jar" --manifest android/AndroidManifest.xml -A "$work/assets" -o "$work/raw.apk"
javac -nowarn -source 11 -target 11 -classpath "$PLATFORM/android.jar" -d "$work/classes" android/MainActivity.java
d8 --release --min-api 24 --lib "$PLATFORM/android.jar" --output "$work" $(find "$work/classes" -name '*.class')
(cd "$work" && zip -qj raw.apk classes.dex)
zipalign -f -p 4 "$work/raw.apk" "$work/aligned.apk"
apksigner sign --ks "$key" --ks-pass "file:$pass" --out build/PulseRunner.apk "$work/aligned.apk"
ls -lh build/PulseRunner.apk
