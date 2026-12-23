#!/bin/bash
# Wraps dist/ in an iPhone app. Needs a Mac with Xcode, and `npm run build` first.
#   ios/build.sh iphoneos          -> build/PulseRunner.ipa (unsigned)
#   ios/build.sh iphonesimulator   -> build/iphonesimulator/PulseRunner.app
set -euo pipefail
cd "$(dirname "$0")/.."
sdk=${1:-iphoneos}; app=build/$sdk/Payload/PulseRunner.app
[ "$sdk" = iphonesimulator ] && app=build/$sdk/PulseRunner.app
target=arm64-apple-ios15.0; [ "$sdk" = iphonesimulator ] && target=$target-simulator
rm -rf "build/$sdk"; mkdir -p "$app"
xcrun --sdk "$sdk" swiftc -parse-as-library -O -module-name PulseRunner -target "$target" ios/*.swift -o "$app/PulseRunner"
cp ios/Info.plist "$app/"
rsync -a --exclude='*.map' dist/ "$app/www/"
sips -z 120 120 public/images/app-icon.png --out "$app/Icon60@2x.png" >/dev/null
sips -z 180 180 public/images/app-icon.png --out "$app/Icon60@3x.png" >/dev/null
if [ "$sdk" = iphoneos ]; then rm -f build/PulseRunner.ipa; (cd "build/$sdk" && zip -qr ../PulseRunner.ipa Payload); fi
