#!/bin/sh
# Collects the programs inside the Mac app: Python, Transmission and Prowlarr.
# Each comes from its own makers, and is used only if it has the fingerprint below.
# CHIP=arm64 (Apple silicon, the default) fills mac/build/tools, CHIP=x86_64 (Intel) fills mac/build/tools-intel.
set -e
cd "$(dirname "$0")"
. ./chip.sh
mkdir -p build/loaded/dav1d "$tools"
python=https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.13.18%2B20261215
prowlarr=https://github.com/Prowlarr/Prowlarr/releases/download/v3.1.0.5799/Prowlarr.master.3.1.0.5799.osx-core
transmission=https://github.com/transmission/transmission/releases/download/4.1.5/transmission-4.1.5.tar.xz
ffmpeg=https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz
built=https://raw.githubusercontent.com/superuser404notfound/FFmpegBuild/1d079deaf86e1bc54e223951a77920bcb266db05

load() { # name, address, fingerprint
  [ -f "build/loaded/$1" ] || curl -fsSL -o "build/loaded/$1" "$2"
  echo "$3  build/loaded/$1" | shasum -a 256 -c - >/dev/null
}
if [ "$CHIP" = arm64 ]; then
  load python-arm64 $python-aarch64-apple-darwin-install_only_stripped.tar.gz d48c41b0e03bb060c3a87e18b00e4b1947671fb0286fa6c9066e1637f40c82c8
  load prowlarr-arm64 $prowlarr-arm64.tar.gz f1eadaafe636fc04a8d95ecb1efc2a26ecef06e39efd87862f3f1d99b8c353b3
else
  load python-x86_64 $python-x86_64-apple-darwin-install_only_stripped.tar.gz f42a1c210e73a27dcbecb5bafc0ef6733b5d9f2606c73fc714ecef3e3428cfc0
  load prowlarr-x86_64 $prowlarr-x64.tar.gz db27a5475400dcead630852f3a2a03d559cf49e415200a09f54933e1c3375fc2
fi
load transmission $transmission 187b86e72850fad36d0cc29ec8a7e7983668c497c674c09247be881efe386105
load ffmpeg-9.1.tar.xz $ffmpeg 1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433  # for the player, see ffmpeg.sh
# dav1d reads AV1, a new kind of video. This is the same one that the Apple TV app uses.
dav1d=$built/Sources/AetherLibdav1d.xcframework/macos-arm64_x86_64/AetherLibdav1d.framework/Versions/A
load dav1d/AetherLibdav1d $dav1d/AetherLibdav1d 5ceba8d9a5640d1bcf5447b165cabdbacf29742837902ee546a03b7bec3e200d
load dav1d/license.txt $built/LICENSES/dav1d.BSD-2-Clause.txt b327887de263238deaa80c34cdd2ff3e0ba1d35db585ce14a37ce3e74ee389e9
load dav1d/common.h $dav1d/Headers/common.h ad1524155895b430df57b1b418564995999af8c1712fadd3b9708c3672413937
load dav1d/data.h $dav1d/Headers/data.h 283e79ba35c3f90083d68f729a82a3d3625945c0776de5e87b4c081f0296a529
load dav1d/dav1d.h $dav1d/Headers/dav1d.h dbc211a0f5480d8c38877dc18380fbd7cd6bb8375ac49a599e0c6e5f5e3ae15e
load dav1d/headers.h $dav1d/Headers/headers.h 3349f02ca7ebc5a09d9a623f83b820769903f86313638a9277b930cdd8071fe8
load dav1d/picture.h $dav1d/Headers/picture.h 66680595e5c6686395073ce55a5dc123369daa7d2f2a0c6df9a13ce8cfb57e17
load dav1d/version.h $dav1d/Headers/version.h ee63fe5d8bba3a84ed9e57360ea593dbd81c7e9b731e2e02ca2724f813b89fdd

rm -rf "${tools:?}/$CHIP" && mkdir -p "$tools/$CHIP"
tar xzf "build/loaded/python-$CHIP" -C "$tools/$CHIP"
tar xzf "build/loaded/prowlarr-$CHIP" -C "$tools/$CHIP"
# What Reelhaul never uses: windows and packages of Python, and the part of Prowlarr that updates itself.
(cd "$tools/$CHIP/python" && rm -rf include share lib/tcl* lib/tk* lib/itcl* lib/thread* lib/libtcl* lib/pkgconfig \
  && cd lib/python3.13 && rm -rf site-packages ensurepip idlelib tkinter turtledemo pydoc_data config-* lib-dynload/_tkinter* test)
(cd "$tools/$CHIP/Prowlarr" && rm -rf Prowlarr.Update ./*.pdb ./*.xml ServiceInstall ServiceUninstall createdump)

# Transmission offers no background program for the Mac, so it is built from its source. This needs cmake and ninja.
if [ ! -f "$tools/transmission-daemon" ]; then
  [ -d build/loaded/transmission-4.1.5 ] || tar xJf build/loaded/transmission -C build/loaded
  # Every library comes from its own source, never from what else is on this Mac: that may be for the other kind of Mac.
  own=$(for each in EVENT2 DEFLATE DHT MINIUPNPC NATPMP UTP B64 PSL; do printf -- "-DUSE_SYSTEM_%s=OFF " $each; done)
  cmake -G Ninja -S build/loaded/transmission-4.1.5 -B "build/loaded/out-$CHIP" -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_OSX_ARCHITECTURES="$CHIP" -DCMAKE_OSX_DEPLOYMENT_TARGET=12.0 -DWITH_CRYPTO=ccrypto $own \
    -DENABLE_DAEMON=ON -DENABLE_MAC=OFF -DENABLE_GTK=OFF -DENABLE_QT=OFF -DENABLE_UTILS=OFF -DENABLE_CLI=OFF -DENABLE_TESTS=OFF \
    -DENABLE_NLS=OFF -DINSTALL_WEB=OFF >/dev/null
  cmake --build "build/loaded/out-$CHIP"
  strip -o "$tools/transmission-daemon" "build/loaded/out-$CHIP/daemon/transmission-daemon"
  codesign --force --sign - "$tools/transmission-daemon"
fi
cp build/loaded/transmission-4.1.5/COPYING "$tools/Transmission-license.txt"
cp "$tools/$CHIP/Prowlarr/LICENSE" "$tools/Prowlarr-license.txt"
cp "$tools/$CHIP/python/lib/python3.13/LICENSE.txt" "$tools/Python-license.txt"
