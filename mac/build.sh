#!/bin/sh
# Builds Reelhaul.app in mac/build, with everything it needs inside.
# It needs Apple's free command line tools (xcode-select --install), cmake and ninja.
set -e
cd "$(dirname "$0")"
. ./chip.sh  # CHIP=x86_64 sh build.sh builds the Intel app
[ -f "$tools/Python-license.txt" ] && [ -d "$tools/$CHIP" ] || sh tools.sh
[ -f "$tools/ffmpeg" ] || sh ffmpeg.sh
icons=build/icon-$CHIP.iconset
rm -rf "$app" "$icons"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$icons"
# The logo with the empty edge macOS expects. The small sizes have their own drawing, with thicker lines.
for size in 16 32 128 256 512; do
  [ $size -le 32 ] && from=icon-small.png || from=icon.png
  sips -z $size $size $from --out "$icons/icon_${size}x$size.png" >/dev/null
  sips -z $((size * 2)) $((size * 2)) $from --out "$icons/icon_${size}x$size@2x.png" >/dev/null
done
iconutil -c icns $icons -o "$app/Contents/Resources/Reelhaul.icns"
cp Info.plist "$app/Contents/Info.plist"
cp -Rc "$tools" "$app/Contents/Resources/tools"
cp -R ../reelhaul-app/hooks/app "$app/Contents/Resources/app"
find "$app/Contents/Resources/app" -name __pycache__ -prune -exec rm -rf {} +
# One app for each kind of Mac, so neither carries the other's programs. Only the window part runs on both,
# so the wrong app can say that it is the wrong one. Without the compatibility libraries it runs on macOS 12 too.
for each in arm64 x86_64; do
  swiftc -O -swift-version 5 -parse-as-library -runtime-compatibility-version none -target "$each-apple-macos12.0" Reelhaul.swift -o "build/window-$CHIP-$each"
done
lipo -create "build/window-$CHIP-arm64" "build/window-$CHIP-x86_64" -output "$app/Contents/MacOS/Reelhaul"
rm "build/window-$CHIP-arm64" "build/window-$CHIP-x86_64"
# macOS may refuse a program without any signature. The Python for Intel comes without, so every program gets one.
find "$app/Contents/Resources/tools" -type f | while IFS= read -r file; do
  case "$(file -b "$file")" in *Mach-O*) codesign --verify "$file" 2>/dev/null || codesign --force --sign - "$file" 2>/dev/null ;; esac
done
codesign --force --sign - "$app"
rm -rf $icons
sh check.sh "$app" "$CHIP"
# The disk image is for people. The zip is for the app, which updates itself with it.
rm -f "build/$zip" "build/$disk" && ditto -c -k --norsrc --noextattr --noqtn --keepParent "$app" "build/$zip"
stage=$(mktemp -d) && cp -Rc "$app" "$stage/Reelhaul.app" 2>/dev/null || cp -R "$app" "$stage/Reelhaul.app"
ln -s /Applications "$stage/Applications" && cp "Start here.html" "$stage/"
hdiutil create -quiet -volname Reelhaul -srcfolder "$stage" -fs HFS+ -format ULMO "build/$disk"
rm -rf "$stage"
echo "Ready: mac/$app, mac/build/$disk and mac/build/$zip"
