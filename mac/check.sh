#!/bin/sh
# Stops the build when something in the app could not run on the Mac it is for: check.sh <app> <arm64 or x86_64>
set -e
app=$1 chip=$2 bad=$(mktemp)
find "$app" -type f | while IFS= read -r file; do
  case "$(file -b "$file")" in *Mach-O*) ;; *) continue ;; esac
  lipo -archs "$file" | grep -qw "$chip" || echo "not for $chip: $file" >>"$bad"
  codesign --verify "$file" 2>/dev/null || echo "no signature: $file" >>"$bad"
  otool -arch "$chip" -l "$file" | awk '$1 == "minos" || ($1 == "version" && old) { split($2, n, "."); if (n[1] > 12) exit 1 } /LC_VERSION_MIN/ { old = 1 } /LC_LOAD/ { old = 0 }' \
    || echo "needs a newer macOS than 12: $file" >>"$bad"
  otool -arch "$chip" -L "$file" | tail -n +2 | awk '{print $1}' | grep -vE '^(/usr/lib/|/System/|@rpath/|@loader_path/|@executable_path/)' | sed "s|^|not inside the app: |" | grep -vF "$(basename "$file")" >>"$bad" || true
done
codesign --verify --deep --strict "$app" || echo "the seal is broken" >>"$bad"
[ -z "$(find "$app" -name '._*' -o -name .DS_Store)" ] || echo "hidden files inside" >>"$bad"
if [ -s "$bad" ]; then cat "$bad" >&2; rm "$bad"; exit 1; fi
rm "$bad"
echo "Checked: every program is for $chip, signed, and runs on macOS 12 or newer"
