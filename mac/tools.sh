#!/bin/sh
# Collects the programs inside the Mac app: Python, Transmission and Prowlarr.
# Each comes from its own makers, and is used only if it has the fingerprint below.
# CHIP=arm64 (Apple silicon, the default) fills mac/build/tools, CHIP=x86_64 (Intel) fills mac/build/tools-intel.
set -e
cd "$(dirname "$0")"
. ./chip.sh
mkdir -p build/loaded "$tools"
python=https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.13.18%2B20261215
prowlarr=https://github.com/Prowlarr/Prowlarr/releases/download/v3.1.0.5799/Prowlarr.master.3.1.0.5799.osx-core
transmission=https://github.com/transmission/transmission/releases/download/4.1.5/transmission-4.1.5.tar.xz
ffmpeg=https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz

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
