#!/bin/sh
# Builds Reelhaul.app in mac/build, with everything it needs inside.
# It needs Apple's free command line tools (xcode-select --install), cmake and ninja.
set -e
cd "$(dirname "$0")"
. ./chip.sh  # CHIP=x86_64 sh build.sh builds the Intel app
[ -f "$tools/Python-license.txt" ] && [ -d "$tools/$CHIP" ] || sh tools.sh
[ -f "$tools/ffmpeg" ] || sh ffmpeg.sh
rm -rf "$app" build/icon.iconset
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" build/icon.iconset
for size in 16 32 128 256 512; do
  sips -z $size $size ../icon.png --out build/icon.iconset/icon_${size}x$size.png >/dev/null
  sips -z $((size * 2)) $((size * 2)) ../icon.png --out build/icon.iconset/icon_${size}x$size@2x.png >/dev/null
done
iconutil -c icns build/icon.iconset -o "$app/Contents/Resources/Reelhaul.icns"
cp Info.plist "$app/Contents/Info.plist"
plutil -replace LSArchitecturePriority -json "[\"$CHIP\"]" "$app/Contents/Info.plist"
cp -Rc "$tools" "$app/Contents/Resources/tools"
cp -R ../reelhaul-app/hooks/app "$app/Contents/Resources/app"
find "$app/Contents/Resources/app" -name __pycache__ -prune -exec rm -rf {} +
# One app for each kind of Mac, so neither carries the other's programs.
swiftc -O -swift-version 5 -parse-as-library -target "$CHIP-apple-macos14.0" Reelhaul.swift -o "$app/Contents/MacOS/Reelhaul"
codesign --force --sign - "$app"
rm -rf build/icon.iconset
rm -f "build/$zip" && ditto -c -k --norsrc --noextattr --noqtn --keepParent "$app" "build/$zip"
echo "Ready: mac/$app and mac/build/$zip"
