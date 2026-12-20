#!/bin/sh
# Runs Prowlarr only while the user searches for a title.
# /switch is written by Reelhaul: "search" exists while there is a search, and "password" is the only key it accepts.
# With the VPN on, it runs only while the tunnel (tun0) exists, so a search is as private as a download.
pid=""
running=""

stop() { # it would wait very long for a website that does not answer, so it gets ten seconds
  if [ -n "$pid" ] && kill "$pid" 2>/dev/null; then
    (sleep 10; kill -9 "$pid" 2>/dev/null) &
    limit=$!
    wait "$pid"
    kill "$limit" 2>/dev/null
  fi
  pid=""
}
trap 'stop; exit 0' TERM INT

while :; do
  vpn=$(cat /switch/vpn 2>/dev/null)
  password=$(cat /switch/password 2>/dev/null)
  wanted=no
  if [ -f /switch/search ] && [ -n "$password" ]; then
    [ "$vpn" = off ] && wanted=yes
    [ "$vpn" = on ] && [ -e /sys/class/net/tun0 ] && wanted=yes
  fi
  if [ "$wanted" = no ] || [ "$running" != "$vpn$password" ]; then
    stop
  fi
  if [ "$wanted" = yes ] && { [ -z "$pid" ] || ! kill -0 "$pid" 2>/dev/null; }; then
    running="$vpn$password"
    # Its own pages stay locked: they ask for a login, and there is no user.
    PROWLARR__AUTH__APIKEY="$password" PROWLARR__AUTH__METHOD=Forms PROWLARR__AUTH__REQUIRED=Enabled \
      PROWLARR__LOG__ANALYTICSENABLED=false PROWLARR__LOG__LEVEL=warn PROWLARR__UPDATE__AUTOMATICALLY=false \
      /app/prowlarr/bin/Prowlarr -nobrowser -data=/config >/dev/null &
    pid=$!
  fi
  sleep 2 &
  wait $!
done
