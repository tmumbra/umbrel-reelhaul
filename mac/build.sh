#!/bin/sh
# Builds Reelhaul.app in mac/build. It needs Apple's free command line tools: xcode-select --install
set -e
cd "$(dirname "$0")"
app=build/Reelhaul.app
rm -rf "$app" build/icon.iconset
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" build/icon.iconset
for size in 16 32 128 256 512; do
  sips -z $size $size ../icon.png --out build/icon.iconset/icon_${size}x$size.png >/dev/null
  sips -z $((size * 2)) $((size * 2)) ../icon.png --out build/icon.iconset/icon_${size}x$size@2x.png >/dev/null
done
iconutil -c icns build/icon.iconset -o "$app/Contents/Resources/Reelhaul.icns"
cp Info.plist "$app/Contents/Info.plist"
for chip in arm64 x86_64; do  # one app for every Mac
  swiftc -O -swift-version 5 -parse-as-library -target "$chip-apple-macos14.0" Reelhaul.swift -o "build/$chip" &
done
wait
lipo -create build/arm64 build/x86_64 -output "$app/Contents/MacOS/Reelhaul"
rm build/arm64 build/x86_64
codesign --force --sign - "$app"
rm -rf build/icon.iconset
(cd build && rm -f Reelhaul-Mac.zip && ditto -c -k --keepParent Reelhaul.app Reelhaul-Mac.zip)
echo "Ready: mac/$app and mac/build/Reelhaul-Mac.zip"
