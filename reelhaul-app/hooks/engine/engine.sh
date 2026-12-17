#!/bin/sh
# Runs Transmission only while there is something to download.
# /switch is written by Reelhaul: "run" exists while there is work, "vpn" says on or off, "password" protects the engine.
# With the VPN on, Transmission runs only while the tunnel (tun0) exists. The firewall in vpn.sh is the real lock.
umask 002
pid=""
running=""

stop() {
  [ -n "$pid" ] && kill "$pid" 2>/dev/null && wait "$pid"
  pid=""
}
trap 'stop; exit 0' TERM INT

while :; do
  vpn=$(cat /switch/vpn 2>/dev/null)
  password=$(cat /switch/password 2>/dev/null)
  wanted=no
  if [ -f /switch/run ] && [ -n "$password" ]; then
    [ "$vpn" = off ] && wanted=yes
    [ "$vpn" = on ] && [ -e /sys/class/net/tun0 ] && wanted=yes
  fi
  if [ "$wanted" = no ] || [ "$running" != "$vpn$password" ]; then
    stop
  fi
  if [ "$wanted" = yes ] && { [ -z "$pid" ] || ! kill -0 "$pid" 2>/dev/null; }; then
    running="$vpn$password"
    transmission-daemon --foreground --config-dir /config --auth --username reelhaul --password "$password" \
      --allowed "*.*.*.*" --no-portmap --encryption-preferred --log-level=error &
    pid=$!
  fi
  sleep 2 &
  wait $!
done
