#!/bin/bash
# Wraps dist/ in an iPhone app: `npm run build`, then ios/build.sh -> build/PulseRunner.ipa (unsigned).
# Needs only Apple's Command Line Tools, not Xcode: those have no iPhone SDK, so the code is
# compiled against the Mac's copy of UIKit and linked to the iPhone libraries named below.
set -euo pipefail
cd "$(dirname "$0")/.."
work=build/iphone; app=$work/Payload/PulseRunner.app
rm -rf "$work"; mkdir -p "$app" "$work/lib"

sdk=$(xcrun --show-sdk-path)
xcrun clang -S -fobjc-arc -Os -target arm64-apple-ios15.0-macabi -isysroot "$sdk" \
  -iframework "$sdk/System/iOSSupport/System/Library/Frameworks" ios/App.m -o "$work/App.s"
sed -i '' '/\.build_version/d' "$work/App.s"
xcrun clang -c -target arm64-apple-ios15.0 "$work/App.s" -o "$work/App.o"

stub() { # library path, then its symbols
  printf -- "--- !tapi-tbd\ntbd-version: 4\ntargets: [ arm64-ios ]\ninstall-name: '%s'\nexports:\n  - targets: [ arm64-ios ]\n    %s\n...\n" "$1" "$2" > "$work/lib/$(basename "$1" | cut -d. -f1).tbd"
}
stub /usr/lib/libSystem.B.dylib "symbols: [ dyld_stub_binder ]"
stub /usr/lib/libobjc.A.dylib "symbols: [ $(nm -u "$work/App.o" | awk '/^_objc_/ && !/\$/ {printf "%s%s", s, $NF; s=", "}'), __objc_empty_cache, _objc_msgSend ]
    objc-classes: [ NSObject ]"
stub /System/Library/Frameworks/CoreFoundation.framework/CoreFoundation "symbols: [ ___CFConstantStringClassReference ]"
stub /System/Library/Frameworks/UIKit.framework/UIKit "symbols: [ _UIApplicationMain ]
    objc-classes: [ UIResponder, UIViewController ]"
stub /System/Library/Frameworks/WebKit.framework/WebKit "symbols: [ _WKWebsiteDataTypeCookies ]"
# WebKit is loaded only for its classes, which are found by name, so the linker must be told to keep it
xcrun ld -arch arm64 -platform_version ios 15.0 16.4 -e _main -o "$app/PulseRunner" "$work/App.o" \
  -L"$work/lib" -lSystem -lobjc "$work"/lib/{CoreFoundation,UIKit}.tbd -needed_library "$work/lib/WebKit.tbd"

cp ios/Info.plist "$app/"
rsync -a --exclude='*.map' dist/ "$app/www/"
sips -z 120 120 public/images/app-icon.png --out "$app/Icon60@2x.png" >/dev/null
sips -z 180 180 public/images/app-icon.png --out "$app/Icon60@3x.png" >/dev/null
codesign -s - --force "$app"
rm -f build/PulseRunner.ipa; (cd "$work" && zip -qr ../PulseRunner.ipa Payload)
ls -lh build/PulseRunner.ipa
