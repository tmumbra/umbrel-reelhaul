# Which Mac the app is built for. Read by tools.sh, ffmpeg.sh and build.sh.
# CHIP=arm64 is Apple silicon (the default), CHIP=x86_64 is Intel. Each gets its own folders and its own disk image and zip.
CHIP=${CHIP:-arm64}
case "$CHIP" in
  arm64) tools=build/tools app=build/Reelhaul.app zip=Reelhaul-Mac.zip disk=Reelhaul-Mac.dmg ;;
  x86_64) tools=build/tools-intel app=build/intel/Reelhaul.app zip=Reelhaul-Mac-Intel.zip disk=Reelhaul-Mac-Intel.dmg ;;
  *) echo "CHIP is arm64 (Apple silicon) or x86_64 (Intel)" >&2; exit 1 ;;
esac
