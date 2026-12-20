#!/bin/sh
# Collects the programs inside the Mac app in mac/build/tools: Python, Transmission and Prowlarr.
# Each comes from its own makers, and is used only if it has the fingerprint below.
set -e
cd "$(dirname "$0")"
mkdir -p build/loaded build/tools
python=https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.13.18%2B20261215
prowlarr=https://github.com/Prowlarr/Prowlarr/releases/download/v3.1.0.5799/Prowlarr.master.3.1.0.5799.osx-core
transmission=https://github.com/transmission/transmission/releases/download/4.1.5/transmission-4.1.5.tar.xz

load() { # name, address, fingerprint
  [ -f "build/loaded/$1" ] || curl -fsSL -o "build/loaded/$1" "$2"
  echo "$3  build/loaded/$1" | shasum -a 256 -c - >/dev/null
}
load python-arm64 $python-aarch64-apple-darwin-install_only_stripped.tar.gz d48c41b0e03bb060c3a87e18b00e4b1947671fb0286fa6c9066e1637f40c82c8
load python-x86_64 $python-x86_64-apple-darwin-install_only_stripped.tar.gz f42a1c210e73a27dcbecb5bafc0ef6733b5d9f2606c73fc714ecef3e3428cfc0
load prowlarr-arm64 $prowlarr-arm64.tar.gz f1eadaafe636fc04a8d95ecb1efc2a26ecef06e39efd87862f3f1d99b8c353b3
load prowlarr-x86_64 $prowlarr-x64.tar.gz db27a5475400dcead630852f3a2a03d559cf49e415200a09f54933e1c3375fc2
load transmission $transmission 187b86e72850fad36d0cc29ec8a7e7983668c497c674c09247be881efe386105

for chip in arm64 x86_64; do
  rm -rf build/tools/$chip && mkdir -p build/tools/$chip
  tar xzf build/loaded/python-$chip -C build/tools/$chip
  tar xzf build/loaded/prowlarr-$chip -C build/tools/$chip
  # What Reelhaul never uses: windows and packages of Python, and the part of Prowlarr that updates itself.
  (cd build/tools/$chip/python && rm -rf include share lib/tcl* lib/tk* lib/itcl* lib/thread* lib/libtcl* lib/pkgconfig \
    && cd lib/python3.13 && rm -rf site-packages ensurepip idlelib tkinter turtledemo pydoc_data config-* lib-dynload/_tkinter* test)
  (cd build/tools/$chip/Prowlarr && rm -rf Prowlarr.Update ./*.pdb ./*.xml ServiceInstall ServiceUninstall createdump)
done

# Transmission offers no background program for the Mac, so it is built from its source. This needs cmake and ninja.
if [ ! -f build/tools/transmission-daemon ]; then
  tar xJf build/loaded/transmission -C build/loaded
  cmake -G Ninja -S build/loaded/transmission-4.1.5 -B build/loaded/out -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_OSX_ARCHITECTURES="arm64;x86_64" -DCMAKE_OSX_DEPLOYMENT_TARGET=14.0 -DWITH_CRYPTO=ccrypto -DUSE_SYSTEM_DEFAULT=OFF \
    -DENABLE_DAEMON=ON -DENABLE_MAC=OFF -DENABLE_GTK=OFF -DENABLE_QT=OFF -DENABLE_UTILS=OFF -DENABLE_CLI=OFF -DENABLE_TESTS=OFF \
    -DENABLE_NLS=OFF -DINSTALL_WEB=OFF >/dev/null
  cmake --build build/loaded/out
  strip -o build/tools/transmission-daemon build/loaded/out/daemon/transmission-daemon
  codesign --force --sign - build/tools/transmission-daemon
fi
cp build/loaded/transmission-4.1.5/COPYING build/tools/Transmission-license.txt
cp build/tools/arm64/Prowlarr/LICENSE build/tools/Prowlarr-license.txt
cp build/tools/arm64/python/lib/python3.13/LICENSE.txt build/tools/Python-license.txt
